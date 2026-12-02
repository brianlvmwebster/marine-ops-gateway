import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,exportJWK,createLocalJWKSet,SignJWT} from 'jose';
import {companyLogin,verifiedLoginIdentity} from '../production/company-login.mjs';
const signing=await generateKeyPair('RS256',{extractable:true});
const keys=createLocalJWKSet({keys:[{...await exportJWK(signing.publicKey),kid:'test',alg:'RS256'}]});
const origin='https://admin.example.invalid',tenant='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222';
test('email enrollment requires authoritative provider proof, not preferred_username',()=>{
 assert.equal(verifiedLoginIdentity('microsoft',{tid:tenant,oid,email:'approved@example.invalid',preferred_username:'approved@example.invalid'}).email,null);
 assert.equal(verifiedLoginIdentity('microsoft',{tid:tenant,oid,email:'Approved@example.invalid',xms_edov:true}).email,'approved@example.invalid');
 assert.throws(()=>verifiedLoginIdentity('microsoft',{tid:'9188040d-6c67-4c5b-b112-36a304b66dad',oid}));
 assert.equal(verifiedLoginIdentity('google',{sub:'123',email:'approved@example.invalid',email_verified:true}).email,null);
 assert.equal(verifiedLoginIdentity('google',{sub:'123',email:'approved@example.invalid',email_verified:true,hd:'example.invalid'}).email,'approved@example.invalid');
 assert.equal(verifiedLoginIdentity('google',{sub:'123',email:'approved@gmail.com',email_verified:false}).email,null);
});
async function flow(provider,options={}){
 let nonce,called=0;const states=new Set();
 const auth=companyLogin({provider,origin,clientId:'test-client',clientSecret:'test-secret',sessionSecret:'test-only-secret-at-least-32-characters'}, {keys,
 store:{begin:async s=>states.add(s),consume:async s=>states.delete(s),session:async(p,s,e)=>{called++;assert.equal(p,provider);return options.denied?null:{id:'test'};}},
 setSession:async r=>r.headers.set('Set-Cookie','__session=signed-session; Secure; HttpOnly; Path=/'),
 fetch:async(url,init)=>{assert.ok(init.body.get('code_verifier'));assert.equal(init.redirect,'error');const claims={nonce,...(provider==='microsoft'?{tid:tenant,oid,email:'approved@example.invalid',xms_edov:true}:{email:'approved@gmail.com',email_verified:true}),...options.claims};const jwt=await new SignJWT(claims).setProtectedHeader({alg:'RS256',kid:'test'}).setSubject('subject').setIssuer(options.issuer||(provider==='microsoft'?`https://login.microsoftonline.com/${tenant}/v2.0`:'https://accounts.google.com')).setAudience(options.audience||'test-client').setIssuedAt().setExpirationTime('5m').sign(signing.privateKey);return Response.json({id_token:jwt});}
 });
 const r=await auth.authorize(new Request(origin+'/_api/auth/company_'+provider+'_authorize?next='+encodeURIComponent(options.next||'/platform')));
 const u=new URL(r.headers.get('location'));nonce=u.searchParams.get('nonce');assert.equal(u.searchParams.get('code_challenge_method'),'S256');
 const callback=origin+'/_api/auth/company_'+provider+'_callback?code=test&state='+u.searchParams.get('state');
 const cookie=r.headers.get('set-cookie').split(';')[0];
 return {auth,callback,cookie,called:()=>called};
}
for(const provider of ['microsoft','google']){
 test(provider+' verifies signed identity, returns to admin, and rejects replay',async()=>{const f=await flow(provider);const req=()=>new Request(f.callback,{headers:{cookie:f.cookie}});const r=await f.auth.callback(req());assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/platform');assert.equal((await f.auth.callback(req())).status,401);assert.equal(f.called(),1);});
 test(provider+' rejects token, browser state, and policy failures',async()=>{for(const options of [{claims:{nonce:'wrong'}},{issuer:'https://evil.invalid'},{audience:'wrong'},{denied:true}]){const f=await flow(provider,options);assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}))).status,401);}const f=await flow(provider);for(const cookie of ['',f.cookie+'; '+f.cookie,f.cookie+'broken'])assert.equal((await f.auth.callback(new Request(f.callback,{headers:{cookie}}))).status,401);assert.equal(f.called(),0);});
 test(provider+' rejects external return URL',async()=>{const f=await flow(provider,{next:'//evil.invalid'});const r=await f.auth.callback(new Request(f.callback,{headers:{cookie:f.cookie}}));assert.equal(r.headers.get('location'),'/');});
}
