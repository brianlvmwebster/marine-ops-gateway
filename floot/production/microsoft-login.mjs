import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {EncryptJWT,jwtDecrypt,jwtVerify,createRemoteJWKSet,SignJWT,importPKCS8} from 'jose';

export const lakeviewTenant='5b007bab-2109-468d-ac89-c12281d41515';
const hash=value=>createHash('sha256').update(value).digest('base64url');
const random=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const safeNext=value=>value==='/platform'?value:value==='/dockscheduler/add-job?outlook=connected'?value:typeof value==='string'&&/^\/(?:$|layout-planner\/?$|dock-builder\/?$|dashboard(?:\/[^?#\\]*)?(?:\?[^#\\]*)?$|mapping\/?$|customers\/?$|parts\/?$|repair-orders\/?$|dockscheduler\/?$|admin(?:\/users)?$)/.test(value)?value:'/';

// Dependencies are explicit so negative token/cookie/replay cases are testable
// without contacting Microsoft or creating real sessions.
export function microsoftLogin(config,deps){
 const cookieName=config.cookieName||'__Host-marine_ops_login';
 if(!['__session','__Host-marine_ops_login'].includes(cookieName))throw Error('Invalid login cookie');
 const cookie=(value,age)=>`${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
 if(config.tenantId!==lakeviewTenant||!/^https:\/\//.test(config.origin)||new URL(config.origin).origin!==config.origin)throw Error('Invalid company login configuration');
 if(!/^[a-f0-9-]{36}$/i.test(config.clientId)||config.sessionSecret.length<32)throw Error('Missing login configuration');
 const issuer=`https://login.microsoftonline.com/${config.tenantId}/v2.0`;
 const authority=`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0`;
 const callback=config.origin+'/_api/auth/microsoft_login_callback';
 const key=createHash('sha256').update('marine-ops-login-state-v1\0'+config.sessionSecret).digest();
 const keys=deps.keys||createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${config.tenantId}/discovery/v2.0/keys`));
 const fetcher=deps.fetch||fetch;
 async function assertion(){
  const privateKey=await importPKCS8(config.privateKey,'PS256');
  return new SignJWT({}).setProtectedHeader({alg:'PS256',typ:'JWT','x5t#S256':config.certificateThumbprint})
   .setIssuer(config.clientId).setSubject(config.clientId).setAudience(authority+'/token').setJti(randomUUID()).setIssuedAt().setNotBefore('0s').setExpirationTime('5m').sign(privateKey);
 }
 return {
  async authorize(request){
   const incoming=new URL(request.url);if(incoming.origin!==config.origin)return new Response('Invalid login origin',{status:400});
   const calendar=incoming.searchParams.get('calendar')==='1';
   if(calendar&&!deps.saveDockOutlookToken)return new Response('Calendar connection unavailable',{status:503});
   const scope=calendar?'openid profile email offline_access User.Read Calendars.ReadWrite.Shared':'openid profile email';
   const state=random(),nonce=random(),verifier=random(),next=safeNext(incoming.searchParams.get('next'));
   await deps.store.begin(hash(state));
   const encrypted=await new EncryptJWT({state,nonce,verifier,next,calendar}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setIssuer(config.origin).setAudience('marine-ops-login').setIssuedAt().setExpirationTime('10m').encrypt(key);
   const url=new URL(authority+'/authorize');url.search=new URLSearchParams({client_id:config.clientId,response_type:'code',response_mode:'query',redirect_uri:callback,scope,state,nonce,code_challenge:hash(verifier),code_challenge_method:'S256'}).toString();
   return new Response(null,{status:302,headers:{Location:url.href,'Set-Cookie':cookie(encrypted,600),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  },
  async callback(request){
   const failure=()=>new Response('Company sign-in could not be completed. Return to /login and try again.',{status:401,headers:{'Set-Cookie':cookie('',0),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
   try{
    const url=new URL(request.url);if(url.origin!==config.origin||url.pathname!==new URL(callback).pathname)return failure();
    const cookies=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
    if(cookies.length!==1||cookies[0].length>4096)return failure();
    const {payload}=await jwtDecrypt(cookies[0].slice(cookieName.length+1),key,{issuer:config.origin,audience:'marine-ops-login',keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM']});
    if(url.searchParams.getAll('state').length!==1||!equal(url.searchParams.get('state'),payload.state))return failure();
    if(!await deps.store.consume(hash(payload.state)))return failure();
    const code=url.searchParams.get('code');if(url.searchParams.has('error')||!code||code.length>8192||url.searchParams.getAll('code').length!==1)return failure();
    const body=new URLSearchParams({client_id:config.clientId,grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:payload.verifier,scope:payload.calendar?'openid profile email offline_access User.Read Calendars.ReadWrite.Shared':'openid profile email',client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:await assertion()});
    const response=await fetcher(authority+'/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok)return failure();const token=await response.json();if(typeof token.id_token!=='string'||token.id_token.length>32768)return failure();
    const {payload:claims}=await jwtVerify(token.id_token,keys,{issuer,audience:config.clientId,algorithms:['RS256'],requiredClaims:['exp','iat','sub','oid','tid','nonce'],maxTokenAge:'10m'});
    if(claims.tid!==lakeviewTenant||!equal(claims.nonce,payload.nonce)||typeof claims.oid!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(claims.oid))return failure();
    // Bind to the restored tenant+object identity, never an email claim.
    const session=await deps.store.session(lakeviewTenant+':'+claims.oid.toLowerCase());
    if(!session)return failure();
    if(payload.calendar){if(!deps.saveDockOutlookToken)return failure();await deps.saveDockOutlookToken(token);}
    const result=new Response(null,{status:303,headers:{Location:safeNext(payload.next),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    await deps.setSession(result,session);if(cookieName!=='__session')result.headers.append('Set-Cookie',cookie('',0));return result;
   }catch{return failure();}
  }
 };
}
