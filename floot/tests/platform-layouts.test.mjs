import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import superjson from 'superjson';
import {layoutsHandler,layoutsStore} from '../platform/layouts.ts';
import {LAKEVIEW_ID} from '../platform/policy.ts';
import {isGatewayOnlyTool} from '../helpers/gatewayToolDestinations.ts';
const document={version:1,booth:{w:720,h:480},labels:true,items:[]};
const url='https://staging.example/_api/layouts/';
test('Layout Utility enforces authentication, Origin, bounded bodies and valid requests',async()=>{
 assert.equal(isGatewayOnlyTool('layouts'),true);
 const denied=layoutsHandler({},async()=>{throw Error();});
 assert.equal((await denied(new Request(url+'list'))).status,401);
 const handler=layoutsHandler({manage:async()=>{throw Error('Must not write');}},async()=>1);
 assert.equal((await handler(new Request(url+'manage',{method:'POST',headers:{Origin:'https://evil.invalid'}}))).status,403);
 assert.equal((await handler(new Request(url+'manage',{method:'POST',headers:{Origin:'https://staging.example'},body:'not-json'}))).status,400);
 assert.equal((await handler(new Request(url+'manage',{method:'POST',headers:{Origin:'https://staging.example'},body:'x'.repeat(4000001)}))).status,413);
 assert.equal((await handler(new Request(url+'load?id=bad'))).status,400);
 assert.equal((await handler(new Request(url+'unknown'))).status,404);
});
test('layouts preserve imported documents, work without Service Desk, and enforce revisions and company access',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const schema='test_layouts_'+Date.now(),setup=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}});
 await setup.unsafe(`create schema ${schema}`);await setup.end();
 const db=postgres(process.env.TEST_DATABASE_URL,{connection:{search_path:schema},onnotice:()=>{}});
 try{
  await db`create table users(id integer primary key,email text,display_name text)`;
  await db`create table native_gateway_members(auth_user_id integer,role text,enabled boolean)`;
  await db`insert into users values(1,'owner@example.invalid','Owner'),(2,'member@example.invalid','Member'),(3,'other@example.invalid','Other')`;
  await db`insert into native_gateway_members values(1,'admin',true),(2,'user',true)`;
  const conn=await db.reserve();
  const legacy=randomUUID();
  try{
   await conn.unsafe(await readFile(new URL('../migrations/007-platform-foundation.sql',import.meta.url),'utf8'));
   await conn`create table saved_layouts(id uuid primary key,name text not null,document jsonb not null,revision integer not null default 1,updated_by text not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now())`;
   await conn`insert into saved_layouts(id,name,document,revision,updated_by) values(${legacy},'Imported plan',${conn.json(document)},7,'legacy@example.invalid')`;
   for(let i=0;i<2;i++)await conn.unsafe(await readFile(new URL('../migrations/028-layouts.sql',import.meta.url),'utf8'));
  }finally{conn.release();}
  const store=layoutsStore(db),handler=layoutsHandler(store,async()=>2);
  assert.equal((await store.load(1,legacy)).revision,7);
  assert.deepEqual((await store.load(2,legacy)).document,document);
  await db`update platform_entitlements set status='disabled' where tool_key='service-desk'`;
  const response=await handler(new Request(url+'manage',{method:'POST',headers:{Origin:'https://staging.example'},body:superjson.stringify({action:'save',name:'New plan',document})}));
  assert.equal(response.status,200);
  const saved=superjson.parse(await response.text());assert.equal(saved.revision,1);
  assert.equal((await store.list(1)).length,2);
  const renamed=await store.manage(1,{action:'rename',id:saved.id,revision:1,name:'Renamed'});assert.equal(renamed.revision,2);
  assert.deepEqual((await store.load(2,saved.id)).document,document);
  await assert.rejects(store.manage(2,{action:'save',id:saved.id,revision:1,name:'Stale',document}),{status:409});
  await assert.rejects(store.manage(2,{action:'delete',id:saved.id,revision:1}),{status:409});
  await assert.rejects(store.manage(2,{action:'save',id:saved.id,name:'Missing revision',document}),{status:400});
  await assert.rejects(store.manage(2,{action:'save',name:'Bad',document:{}}));
  const changed={...document,booth:{w:100,h:200}};
  await store.manage(2,{action:'save',id:saved.id,revision:2,name:'Updated',document:changed});
  assert.deepEqual((await store.load(1,saved.id)).document,changed);
  const copy=await store.manage(2,{action:'save',name:'Copy',document:changed});assert.notEqual(copy.id,saved.id);
  await assert.rejects(store.list(3),{status:403});
  const other=randomUUID(),foreign=randomUUID();
  await db`insert into platform_companies(id,slug,name) values(${other},'other','Other')`;
  await db`insert into saved_layouts(id,company_id,name,document,updated_by) values(${foreign},${other},'Other company',${db.json(document)},'other@example.invalid')`;
  await assert.rejects(store.load(1,foreign),{status:404});
  await assert.rejects(store.manage(1,{action:'delete',id:foreign,revision:1}),{status:409});
  await store.manage(1,{action:'delete',id:saved.id,revision:3});
  await assert.rejects(store.load(2,saved.id),{status:404});
  await db`update platform_memberships set status='suspended' where user_id=2`;
  await assert.rejects(store.list(2),{status:403});
  await db`update platform_entitlements set status='disabled' where tool_key='layouts'`;
  await assert.rejects(store.list(1),{status:403});
  await assert.rejects(store.manage(1,{action:'delete',id:copy.id,revision:1}),{status:403});
  const rerun=await db.reserve();
  try{await rerun.unsafe(await readFile(new URL('../migrations/028-layouts.sql',import.meta.url),'utf8'));}finally{rerun.release();}
  await assert.rejects(store.list(1),{status:403}); // Rerunning must not re-enable revoked access.
 }finally{await db.end();const clean=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}});await clean.unsafe(`drop schema ${schema} cascade`);await clean.end();}
});
