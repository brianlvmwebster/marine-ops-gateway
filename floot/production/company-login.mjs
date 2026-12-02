import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {EncryptJWT,jwtDecrypt,jwtVerify,createRemoteJWKSet,decodeJwt} from 'jose';
const hash=v=>createHash('sha256').update(v).digest('base64url');
const random=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const nextPath=v=>typeof v==='string'&&/^\/(?:platform|companies|customers|tools|company\/admin)?$/.test(v)?v:'/';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function verifiedLoginIdentity(provider,c){
 if(provider==='microsoft'){
  if(typeof c.tid!=='string'||!uuid.test(c.tid)||c.tid==='9188040d-6c67-4c5b-b112-36a304b66dad'||typeof c.oid!=='string'||!uuid.test(c.oid))throw Error('Work account required');
  return {subject:c.tid.toLowerCase()+':'+c.oid.toLowerCase(),email:c.xms_edov===true&&typeof c.email==='string'?c.email.trim().toLowerCase():null};
 }
 if(typeof c.sub!=='string'||!c.sub)throw Error('Identity required');
 const email=typeof c.email==='string'?c.email.trim().toLowerCase():'';
 return {subject:c.sub,email:c.email_verified===true&&(email.endsWith('@gmail.com')||(typeof c.hd==='string'&&c.hd.length>0))?email:null};
}
// A separate multi-tenant registration leaves Lakeview's calendar integration intact.
export function companyLogin(config,deps){
 const {provider,origin,clientId,clientSecret,sessionSecret}=config;
 if(!['microsoft','google'].includes(provider)||!clientId||!clientSecret||sessionSecret?.length<32||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('Invalid company sign-in configuration');
 const ms=provider==='microsoft',authority='https://login.microsoftonline.com/organizations/oauth2/v2.0';
 const authorize=ms?authority+'/authorize':'https://accounts.google.com/o/oauth2/v2/auth';
 const token=ms?authority+'/token':'https://oauth2.googleapis.com/token';
 const callback=origin+'/_api/auth/company_'+provider+'_callback';
 const keys=deps.keys||createRemoteJWKSet(new URL(ms?'https://login.microsoftonline.com/organizations/discovery/v2.0/keys':'https://www.googleapis.com/oauth2/v3/certs'));
 const key=createHash('sha256').update('marine-ops-company-'+provider+'\0'+sessionSecret).digest();
 const cookie=(v,age)=>`__session=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
 return {
  async authorize(request){
   const u=new URL(request.url);if(u.origin!==origin)return new Response('Invalid origin',{status:400});
   const state=random(),nonce=random(),verifier=random(),next=nextPath(u.searchParams.get('next'));
   await deps.store.begin(hash(state));
   const encrypted=await new EncryptJWT({state,nonce,verifier,next}).setProtectedHeader({alg:'dir',enc:'A256GCM'}).setIssuer(origin).setAudience(provider).setIssuedAt().setExpirationTime('10m').encrypt(key);
   const url=new URL(authorize);url.search=new URLSearchParams({client_id:clientId,response_type:'code',redirect_uri:callback,scope:'openid profile email',state,nonce,code_challenge:hash(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();
   return new Response(null,{status:302,headers:{Location:url.href,'Set-Cookie':cookie(encrypted,600),'Cache-Control':'no-store'}});
  },
  async callback(request){const fail=()=>new Response('Sign-in failed. Use an approved email and provider, or contact your administrator.',{status:401,headers:{'Set-Cookie':cookie('',0),'Cache-Control':'no-store'}});try{
   const u=new URL(request.url);if(u.origin!==origin||u.pathname!==new URL(callback).pathname)return fail();
   const cookies=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__session='));
   if(cookies.length!==1||cookies[0].length>4096)return fail();
   const {payload}=await jwtDecrypt(cookies[0].slice(10),key,{issuer:origin,audience:provider,keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM']});
   if(u.searchParams.getAll('state').length!==1||!equal(u.searchParams.get('state'),payload.state)||!await deps.store.consume(hash(payload.state)))return fail();
   const code=u.searchParams.get('code');if(u.searchParams.has('error')||!code||code.length>8192||u.searchParams.getAll('code').length!==1)return fail();
   const response=await (deps.fetch||fetch)(token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:payload.verifier}),signal:AbortSignal.timeout(15000),redirect:'error'});
   if(!response.ok)return fail();const data=await response.json();if(typeof data.id_token!=='string'||data.id_token.length>32768)return fail();
   // The untrusted tid only constructs a fixed-host issuer; jwtVerify validates it below.
   const tid=ms?decodeJwt(data.id_token).tid:null;if(ms&&(typeof tid!=='string'||!uuid.test(tid)))return fail();
   const issuer=ms?`https://login.microsoftonline.com/${tid}/v2.0`:['https://accounts.google.com','accounts.google.com'];
   const {payload:claims}=await jwtVerify(data.id_token,keys,{issuer,audience:clientId,algorithms:['RS256'],requiredClaims:['exp','iat','sub','nonce'],maxTokenAge:'10m'});
   if(!equal(claims.nonce,payload.nonce))return fail();
   const identity=verifiedLoginIdentity(provider,claims);
   const session=await deps.store.session(provider,identity.subject,identity.email);if(!session)return fail();
   const result=new Response(null,{status:303,headers:{Location:nextPath(payload.next),'Cache-Control':'no-store'}});await deps.setSession(result,session);return result;
  }catch{return fail();}}
 };
}
