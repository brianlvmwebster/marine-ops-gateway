import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {productionOnly,productionRequestOrigin} from '../production/config.ts';
const environment={APP_ENV:'production',GOOGLE_CLOUD_PROJECT:'marine-ops',DATABASE_URL:'postgres://test:test@localhost/marine_ops_production',FLOOT_DATABASE_URL:'',JWT_SECRET:'test-only-session-secret-that-is-long-enough',PUBLIC_ORIGIN:'https://lakeviewwebster.marineopstech.net',VERIFICATION_ORIGIN:'',MICROSOFT_CLIENT_ID:'4b08a629-065a-4e50-a273-809fe9cdf79f',MICROSOFT_PRIVATE_KEY:'test-placeholder-not-used-for-authentication',MICROSOFT_CERTIFICATE_THUMBPRINT:'test-placeholder',CALENDAR_SYNC_DISABLED:'true',CLOUD_SQL_CONNECTION_NAME:''};
test('production rejects staging data, alternate hosts, and enabled Outlook sync',()=>{
 const saved={...process.env};try{
  Object.assign(process.env,environment);productionOnly();
  for(const [key,value] of [['DATABASE_URL','postgres://test:test@localhost/marine_ops_staging'],['PUBLIC_ORIGIN','https://evil.invalid'],['CALENDAR_SYNC_DISABLED','false'],['VERIFICATION_ORIGIN','https://evil.invalid'],['FLOOT_DATABASE_URL','postgres://old-production']]){
   process.env[key]=value;assert.throws(productionOnly);Object.assign(process.env,environment);
  }
 }finally{process.env=saved;}
});
test('production runtime denies anonymous APIs, legacy login, and integration writes without Floot',async()=>{
 const child=spawn(process.execPath,['--import','tsx','production/server.ts'],{env:{...process.env,...environment,PORT:'18090'},stdio:'pipe'});
 let output='';child.stderr.on('data',d=>output+=d);
 try{
  let ready=false;for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:18090/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.ok(ready,output);
  for(const path of ['/_api/auth/session','/_api/platform','/_api/customers','/_api/units','/_api/parts','/_api/repair-orders','/_api/import-updates','/_api/dock-quotes','/_api/jobs','/_api/gateway/image','/_api/gateway/members','/_api/mapping/maps','/_api/layouts/list','/_api/layouts/load','/_api/layouts/manage'])assert.equal((await fetch('http://127.0.0.1:18090'+path)).status,401,path);
  assert.equal((await fetch('http://127.0.0.1:18090/_api/import-updates/ros/apply',{method:'POST'})).status,401);
  for(const path of ['/_api/auth/register_with_password','/_api/auth/microsoft_login_establish_session','/_api/calendar/sync','/_api/imports/run'])assert.equal((await fetch('http://127.0.0.1:18090'+path,{method:'POST'})).status,403,path);
  assert.equal((await fetch('http://127.0.0.1:18090/_api/auth/microsoft_login_callback?code=bad&state=bad')).status,401);
  assert.equal((await fetch('http://127.0.0.1:18090/static/__dev/notes/test')).status,404);
 }finally{child.kill();}
});

test('Firebase forwarding selects only the owned verification origin',()=>{
 const saved={...process.env};try{
  Object.assign(process.env,environment,{VERIFICATION_ORIGIN:'https://marine-ops.web.app'});productionOnly();
  const incoming='http://marine-ops-production-914300457968.us-east1.run.app/login';
  assert.equal(productionRequestOrigin(new Request(incoming,{headers:{'x-forwarded-host':'marine-ops.web.app'}})),'https://marine-ops.web.app');
  for(const host of ['evil.invalid','marine-ops.web.app.evil.invalid','marine-ops.web.app, evil.invalid','https://marine-ops.web.app'])
   assert.equal(productionRequestOrigin(new Request(incoming,{headers:{'x-forwarded-host':host}})),environment.PUBLIC_ORIGIN);
  delete process.env.VERIFICATION_ORIGIN;
  assert.equal(productionRequestOrigin(new Request(incoming,{headers:{'x-forwarded-host':'marine-ops.web.app'}})),environment.PUBLIC_ORIGIN);
 }finally{process.env=saved;}
});
