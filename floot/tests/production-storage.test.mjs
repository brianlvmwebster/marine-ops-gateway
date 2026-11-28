import {test} from 'node:test';
import assert from 'node:assert/strict';
import {productionObjects,boundedBytes} from '../production/storage.ts';
test('private storage uses runtime identity, create-only uploads and rejects conflicting retries',async()=>{
 let identities=0,uploads=0;const saved=new Map();
 const store=productionObjects(async(input,init)=>{
  const url=new URL(input);
  if(url.hostname==='metadata.google.internal'){identities++;assert.equal(init.headers['Metadata-Flavor'],'Google');return Response.json({access_token:'synthetic-token',expires_in:3600});}
  assert.equal(url.hostname,'storage.googleapis.com');assert.equal(init.headers.Authorization,'Bearer synthetic-token');assert.equal(init.redirect,'error');
  assert.ok(url.pathname.includes('/b/marine-ops-production-uploads/o'));
  if(init.method==='POST'){uploads++;assert.equal(url.searchParams.get('ifGenerationMatch'),'0');const key=url.searchParams.get('name');if(saved.has(key))return new Response(null,{status:412});saved.set(key,Buffer.from(init.body));return Response.json({generation:'1'});}
  const key=decodeURIComponent(url.pathname.split('/o/')[1]);assert.equal(url.searchParams.get('alt'),'media');return new Response(saved.get(key));
 });
 const bytes=Buffer.from('synthetic image');await store.put('private/mapping/test',bytes,'image/png');assert.deepEqual(await store.get('private/mapping/test'),bytes);
 await store.put('private/mapping/test',bytes,'image/png');await assert.rejects(store.put('private/mapping/test',Buffer.from('different image'),'image/png'),/different content/);
 await assert.rejects(store.get('../outside'),/Invalid/);assert.equal(identities,1);assert.equal(uploads,3);
});
test('private storage fails closed on identity failure and oversized responses',async()=>{
 const store=productionObjects(async()=>new Response(null,{status:403}));await assert.rejects(store.get('private/test'),/identity unavailable/);
 await assert.rejects(boundedBytes(new Response('12345'),4),/size limit/);
});
