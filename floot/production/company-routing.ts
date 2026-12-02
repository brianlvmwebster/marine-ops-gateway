import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {EncryptJWT,jwtDecrypt} from 'jose';
import {companyOrigin,LOGIN_ORIGIN,ADMIN_ORIGIN,subdomainSchema} from '../platform/company-address';
import {PlatformError} from '../platform/policy';
import {checkCompanySession} from './company-login-store';
const hash=(v:string)=>createHash('sha256').update(v).digest('base64url');
export async function companyForHost(db:any,origin:string){
 const host=new URL(origin).hostname;
 if(!host.endsWith('.marineopstech.net')||origin===LOGIN_ORIGIN)return null;
 const subdomain=host.slice(0,-'.marineopstech.net'.length);
 if(!subdomainSchema.safeParse(subdomain).success)throw new PlatformError(404,'Company address not found.');
 const [company]=await db`select id,name,status,subdomain from platform_companies where subdomain=${subdomain}`;
 if(!company)throw new PlatformError(404,'Company address not found.');return company;
}
export async function companyHostAccess(db:any,request:Request,user:number){
 const company=await companyForHost(db,new URL(request.url).origin);if(!company)return;
 if(company.status!=='active'||!(await db`select 1 from platform_memberships where company_id=${company.id} and user_id=${user} and status='active'`).length)throw new PlatformError(403,'Company access is unavailable.');
 const requested=new URL(request.url).searchParams.get('companyId');
 if(requested&&requested!==company.id)throw new PlatformError(403,'Open this company at its own address.');
}
export function companyTransferStore(db:any){return {
 async target(origin:string,user:number){
  if(origin===ADMIN_ORIGIN){if(!(await db`select 1 from platform_operators where user_id=${user}`).length)throw new PlatformError(403,'Platform operator access required.');return;}
  const company=await companyForHost(db,origin);if(!company||origin!==companyOrigin(company.subdomain)||company.status!=='active'||!(await db`select 1 from platform_memberships where company_id=${company.id} and user_id=${user} and status='active'`).length)throw new PlatformError(403,'Company access is unavailable.');
 },
 async issue(session:{id:string},user:number,origin:string,state:string){
  await checkCompanySession(db,session.id,user);await this.target(origin,user);
  const code=randomBytes(32).toString('base64url');
  await db`delete from platform_login_transfers where expires_at<now()`;
  await db`insert into platform_login_transfers(code_hash,state_hash,target_origin,session_id,expires_at) values(${hash(code)},${hash(state)},${origin},${session.id},now()+interval '60 seconds')`;return code;
 },
 async redeem(code:string,state:string,origin:string){return db.begin(async(tx:any)=>{
  const [transfer]=await tx`delete from platform_login_transfers where code_hash=${hash(code)} and state_hash=${hash(state)} and target_origin=${origin} and expires_at>now() returning session_id`;
  if(!transfer)throw new PlatformError(401,'Sign-in link expired. Start again.');
  const [session]=await tx`select user_id,login_provider from sessions where id=${transfer.session_id} and expires_at>now()`;
  if(!session)throw new PlatformError(401,'Sign in again.');
  await checkCompanySession(tx,transfer.session_id,session.user_id);await companyTransferStore(tx).target(origin,session.user_id);
  const id=randomBytes(32).toString('base64url'),now=Date.now();
  await tx`insert into sessions(id,user_id,login_provider,expires_at) values(${id},${session.user_id},${session.login_provider},now()+interval '1 day')`;
  return {id,createdAt:now,lastAccessed:now};
 });}
};}
export function companyRouting(db:any,authenticate:(r:Request)=>Promise<any>,setSession:(r:Response,s:any)=>Promise<void>,secret:string){
 const key=createHash('sha256').update('marine-ops-handoff\0'+secret).digest(),store=companyTransferStore(db);
 const redirect=(location:string,cookie?:string)=>new Response(null,{status:303,headers:{Location:location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(cookie?{'Set-Cookie':cookie}:{})}});
 return async(request:Request)=>{try{
  const u=new URL(request.url),origin=u.origin;
  if(u.pathname==='/_api/auth/company-entry'){
   if(origin!==ADMIN_ORIGIN&&!await companyForHost(db,origin))throw new PlatformError(404,'Company address not found.');
   const state=randomBytes(32).toString('base64url');
   const encrypted=await new EncryptJWT({state}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setIssuer(origin).setAudience('company-handoff').setIssuedAt().setExpirationTime('2m').encrypt(key);
   return redirect(LOGIN_ORIGIN+'/_api/auth/company-transfer?target='+encodeURIComponent(origin)+'&state='+state,`__session=${encrypted}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=120`);
  }
  if(u.pathname==='/_api/auth/company-transfer'){
   if(origin!==LOGIN_ORIGIN)throw new PlatformError(400,'Use the main sign-in page.');
   const target=u.searchParams.get('target')||'',state=u.searchParams.get('state')||'';
   if(!/^[A-Za-z0-9_-]{43}$/.test(state)||u.searchParams.getAll('target').length!==1||u.searchParams.getAll('state').length!==1)throw new PlatformError(400,'Invalid sign-in request.');
   let auth;try{auth=await authenticate(request);}catch{return redirect('/login');}
   const code=await store.issue(auth.session,auth.user.id,target,state);
   return redirect(target+'/_api/auth/company-transfer-callback?code='+code+'&state='+state);
  }
  if(u.pathname==='/_api/auth/company-transfer-callback'){
   const cookies=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__session='));
   if(cookies.length!==1||cookies[0].length>4096)throw new PlatformError(401,'Start sign-in again.');
   const {payload}=await jwtDecrypt(cookies[0].slice(10),key,{issuer:origin,audience:'company-handoff',keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM']});
   const state=u.searchParams.get('state')||'',code=u.searchParams.get('code')||'';
   if(typeof payload.state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)||!/^[A-Za-z0-9_-]{43}$/.test(code)||u.searchParams.getAll('state').length!==1||u.searchParams.getAll('code').length!==1||payload.state.length!==state.length||!timingSafeEqual(Buffer.from(payload.state),Buffer.from(state)))throw new PlatformError(401,'Start sign-in again.');
   const session=await store.redeem(code,state,origin),response=redirect(origin===ADMIN_ORIGIN?'/platform':'/');await setSession(response,session);return response;
  }
  return new Response('Not found',{status:404});
 }catch(e){return new Response(e instanceof PlatformError?e.message:'Sign-in transfer failed. Start again at www.marineopstech.net.',{status:e instanceof PlatformError?e.status:401,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}};
}
