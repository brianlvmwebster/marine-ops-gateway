import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportPKCS8,exportJWK,createLocalJWKSet,SignJWT} from 'jose';
import {microsoftLogin,lakeviewTenant} from '../production/microsoft-login.mjs';
const signing=await generateKeyPair('RS256',{extractable:true});
const clientKey=await generateKeyPair('PS256',{extractable:true});
const jwk={...await exportJWK(signing.publicKey),kid:'test-key',alg:'RS256'};
const config={tenantId:lakeviewTenant,origin:'https://example.invalid',clientId:'00000000-0000-4000-8000-000000000001',sessionSecret:'test-only-session-secret-that-is-long-enough',privateKey:await exportPKCS8(clientKey.privateKey),certificateThumbprint:'test-only-thumbprint'};
async function flow(options={}){
 const states=new Set();let saved=0,exchanges=0,subject,calendarSaved=0;
 let nonce;
 const auth=microsoftLogin({...config,cookieName:options.cookieName},{
  keys:createLocalJWKSet({keys:[jwk]}),
  saveDockOutlookToken:options.calendar?async()=>{if(options.calendarDenied)throw Error('Denied');calendarSaved++;}:undefined,
  store:{begin:async s=>states.add(s),consume:async s=>states.delete(s),session:async s=>{subject=s;return options.disabled?null:{id:'test-session',createdAt:Date.now(),lastAccessed:Date.now()};}},
  setSession:async response=>{saved++;response.headers.set('Set-Cookie',(options.cookieName==='__session'?'__session':'floot_built_app_session')+'=test; Secure; HttpOnly; Path=/');},
  fetch:async (url,init)=>{
   exchanges++;assert.equal(url,`https://login.microsoftonline.com/${lakeviewTenant}/oauth2/v2.0/token`);
   assert.equal(init.body.get('client_secret'),null);assert.ok(init.body.get('client_assertion'));assert.ok(init.body.get('code_verifier'));
   const token=await new SignJWT({tid:lakeviewTenant,oid:'00000000-0000-4000-8000-000000000002',nonce,...options.claims}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer(options.issuer||`https://login.microsoftonline.com/${lakeviewTenant}/v2.0`).setAudience(options.audience||config.clientId).setSubject('test-subject').setIssuedAt().setExpirationTime(options.expiration||'5m').sign(signing.privateKey);
   return Response.json({id_token:options.tamper?token.slice(0,-8)+'AAAAAAAA':token});
  }
 });
 const start=await auth.authorize(new Request(config.origin+'/_api/auth/microsoft_login_authorize?next='+encodeURIComponent(options.next||'/dock-builder')+(options.calendar?'&calendar=1':'')));
 const authorize=new URL(start.headers.get('location'));nonce=authorize.searchParams.get('nonce');
 assert.equal(authorize.searchParams.get('scope'),options.calendar?'openid profile email offline_access User.Read Calendars.ReadWrite.Shared':'openid profile email');assert.equal(authorize.searchParams.get('code_challenge_method'),'S256');
 const cookie=start.headers.get('set-cookie').split(';')[0];
 const callback=new URL(config.origin+'/_api/auth/microsoft_login_callback');callback.searchParams.set('code','test-code');callback.searchParams.set('state',authorize.searchParams.get('state'));
 return {auth,callback,cookie,states,result:()=>({saved,exchanges,subject,calendarSaved})};
}
test('valid signed company identity creates a session; state is single use',async()=>{
 const f=await flow();const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));
 assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/dock-builder');assert.equal(f.result().saved,1);
 assert.equal(f.result().subject,lakeviewTenant+':00000000-0000-4000-8000-000000000002');
 assert.match(r.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);assert.equal(f.result().saved,1);assert.equal(f.result().exchanges,1);
});
for(const [name,options] of Object.entries({wrongTenant:{claims:{tid:'different'}},wrongNonce:{claims:{nonce:'different'}},wrongIssuer:{issuer:'https://evil.invalid'},wrongAudience:{audience:'wrong-app'},expired:{expiration:'-1m'},badSignature:{tamper:true},disabled:{disabled:true},badObjectId:{claims:{oid:'not-an-object-id'}}})){
 test(name+' cannot create a session',async()=>{const f=await flow(options);assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);assert.equal(f.result().saved,0);});
}
test('missing, tampered and duplicate browser cookies are rejected before token exchange',async()=>{
 for(const mode of ['missing','tampered','duplicate']){const f=await flow();const cookie=mode==='missing'?'':mode==='duplicate'?f.cookie+'; '+f.cookie:f.cookie.slice(0,-8)+'AAAAAAAA';
 assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie}}))).status,401);assert.equal(f.result().exchanges,0);}
});
test('state mismatch does not exchange a code or consume the valid flow',async()=>{
 const f=await flow();f.callback.searchParams.set('state','wrong');assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);assert.equal(f.states.size,1);assert.equal(f.result().exchanges,0);
});
test('external return addresses cannot redirect users off site',async()=>{
 const f=await flow({next:'//evil.invalid'});const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/');
});
test('wrong tenant and insecure origin configurations refuse startup',()=>{
 assert.throws(()=>microsoftLogin({...config,tenantId:'other'},{}));assert.throws(()=>microsoftLogin({...config,origin:'http://example.invalid'},{}));
});


test('Firebase forwards one session cookie through PKCE and replaces it without clearing the new session',async()=>{
 const f=await flow({cookieName:'__session'});assert.match(f.cookie,/^__session=/);
 const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));
 assert.equal(r.status,303);assert.equal(r.headers.getSetCookie().length,1);
 assert.match(r.headers.get('set-cookie'),/^__session=test;/);assert.doesNotMatch(r.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);
});

test('calendar authorization uses verified login and refuses a failed credential save',async()=>{
 for(const denied of [false,true]){const f=await flow({calendar:true,calendarDenied:denied,next:'/dockscheduler'});const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));assert.equal(r.status,denied?401:303);assert.equal(f.result().calendarSaved,denied?0:1);assert.equal(f.result().saved,denied?0:1);assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);}
});

test('calendar reconnect returns only to the allowlisted form route',async()=>{
 const f=await flow({calendar:true,next:'/dockscheduler/add-job?outlook=connected'});
 const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));
 assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/dockscheduler/add-job?outlook=connected');
 const bad=await flow({calendar:true,next:'/dockscheduler/add-job?outlook=connected&next=https://evil.invalid'});
 assert.equal((await bad.auth.callback(new Request(bad.callback,{headers:{cookie:bad.cookie}}))).headers.get('location'),'/');
});

test('Microsoft login returns to the exact planner route and rejects lookalike paths',async()=>{
 for(const [next,expected] of [['/layout-planner/','/layout-planner/'],['/layout-planner','/layout-planner'],['/layout-planner/evil','/'],['/layout-planner.evil','/']]){const f=await flow({next});const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));assert.equal(r.status,303);assert.equal(r.headers.get('location'),expected);}
});
