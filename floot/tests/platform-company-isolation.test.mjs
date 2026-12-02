import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import sharp from 'sharp';
import {withCompany,currentCompanyId,lakeviewCompany as lake,schedulerSchema} from '../platform/company-context.ts';
import {platformDatabase,companyDatabase} from '../platform/database.ts';
import {platformStore} from '../platform/store.ts';
import {customersStore} from '../platform/customers.ts';
import {layoutsStore} from '../platform/layouts.ts';
import {mappingStore} from '../platform/mapping.ts';
import {dockQuoteStore} from '../platform/dock-quotes.ts';
import {schedulerHandler} from '../platform/dock-scheduler.ts';
import {db as kyselyDb} from '../helpers/db.tsx';
const demo='00000000-0000-4000-8000-000000000002';
test('request context remains isolated across asynchronous work and rejects central app access',async()=>{
 await Promise.all([lake,demo].map(id=>withCompany(id,async()=>{await new Promise(r=>setTimeout(r,10));assert.equal(currentCompanyId(),id);}))); 
 assert.throws(()=>withCompany(null,currentCompanyId),{status:403});
 assert.equal(withCompany(demo,schedulerSchema),'dock_scheduler_00000000000040008000000000000002');
});
test('all apps isolate two companies at database, store and pooled-client boundaries',{skip:!process.env.TEST_DATABASE_URL,timeout:120000},async()=>{
 const root=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}}),name='tenant_test_'+Date.now(),role=name+'_app';
 await root.unsafe(`CREATE DATABASE ${name}`);
 const u=new URL(process.env.TEST_DATABASE_URL);u.pathname='/'+name;
 const admin=postgres(u.toString(),{onnotice:()=>{},max:1});let clients=[];
 const oldEnv={...process.env};
 try{
  await admin.unsafe(await readFile(new URL('../staging/000-baseline.sql',import.meta.url),'utf8'));
  for(const file of (await readdir(new URL('../migrations/',import.meta.url))).filter(x=>x.endsWith('.sql')&&!x.startsWith('006-')).sort()){
   const conn=await admin.reserve();try{await conn.unsafe(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));}catch(e){e.message=file+': '+e.message;throw e;}finally{conn.release();}
  }
  // Repeat migration to exercise safe deployment retries, without reseeding access.
  await admin.unsafe(await readFile(new URL('../migrations/032-company-app-isolation.sql',import.meta.url),'utf8'));
  await admin`insert into users(id,email,display_name) values(1,'both@example.invalid','Synthetic both'),(2,'lake-only@example.invalid','Synthetic Lakeview')`;
  await admin`insert into platform_memberships(company_id,user_id,role,status) values(${lake},1,'owner','active'),(${demo},1,'owner','active'),(${lake},2,'member','active')`;
  await admin`insert into platform_operators(user_id) values(1)`;
  assert.equal((await admin`select 1 from platform_entitlements where company_id=${demo} and status='enabled'`).length,0);
  assert.equal((await admin`select 1 from platform_tools where rollout_company_id is not null`).length,0);
  await admin.unsafe(`CREATE ROLE ${role} LOGIN PASSWORD 'disposable_test_only' NOSUPERUSER NOBYPASSRLS`);
  await admin.unsafe(`GRANT USAGE ON SCHEMA public,dock_scheduler_lakeview,dock_scheduler_00000000000040008000000000000002 TO ${role}`);
  for(const schema of ['public','dock_scheduler_lakeview','dock_scheduler_00000000000040008000000000000002']){
   await admin.unsafe(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
   await admin.unsafe(`GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`);
  }
  u.username=role;u.password='disposable_test_only';process.env.DATABASE_URL=u.toString();process.env.APP_ENV='production';delete process.env.CLOUD_SQL_CONNECTION_NAME;
  const sql=platformDatabase(),platform=platformStore(sql),customers=customersStore(sql),layouts=layoutsStore(sql),quotes=dockQuoteStore(sql),maps=mappingStore(sql);
  for(const id of [lake,demo]){
   for(const tool of await admin`select key from platform_tools`){const before=(await admin`select version from platform_entitlements where company_id=${id} and tool_key=${tool.key}`)[0];await withCompany(null,()=>platform.setEntitlement(1,id,{toolKey:tool.key,status:'enabled',version:before?.version||0}));}
  }
  await admin`insert into dock_scheduler_lakeview.scheduler_imports(id,source_hash,snapshot_hash,headers,expected_count) values(${randomUUID()},'synthetic','synthetic','[]',0)`;
  await admin`insert into dock_scheduler_lakeview.scheduler_record_state(singleton,active_import) select true,id from dock_scheduler_lakeview.scheduler_imports limit 1`;
  // A multi-company user keeps the existing Lakeview gateway approval boundary.
  process.env.JWT_SECRET='disposable-company-isolation-test-secret';
  const {setServerSession,CookieName}=await import('../helpers/getSetServerSession.tsx');
  const {nativeGatewayAccess}=await import('../helpers/nativeGatewayAccess.tsx');
  await admin`insert into platform_login_policy(user_id,microsoft) values(1,true)`;
  await admin`insert into native_gateway_members(email,role,enabled,auth_user_id,service_user_id) values('both@example.invalid','user',true,1,'legacy-user')`;
  await admin`insert into sessions(id,user_id,login_provider,expires_at) values('isolated-session',1,'microsoft',now()+interval '1 hour')`;
  const signed=new Response();await setServerSession(signed,{id:'isolated-session',createdAt:Date.now(),lastAccessed:Date.now()});
  const cookie=signed.headers.get('set-cookie').split(';')[0];
  const native=(id)=>withCompany(id,()=>nativeGatewayAccess(new Request('https://'+(id===lake?'lakeviewwebster':'mot-demo')+'.marineopstech.net/_api/gateway/links',{headers:{cookie}})));
  assert.equal((await native(lake)).role,'user');assert.equal((await native(demo)).role,'admin');
  await admin`update native_gateway_members set enabled=false where auth_user_id=1`;
  await assert.rejects(native(lake),{status:403});assert.equal((await native(demo)).authUserId,1);
  await admin`update native_gateway_members set enabled=true where auth_user_id=1`;
  const customerData={first_name:'Synthetic',last_name:'Contact',email:'',home_phone:'',work_phone:'',mobile_phone:'',addresses:[],notes:'',status:'active'};
  const fixture={};
  for(const id of [lake,demo])await withCompany(id,async()=>{
   clients.push(companyDatabase());
   const customer=await customers.save(1,id,undefined,0,{...customerData,notes:id});
   const [job]=await sql`insert into service_jobs(data) values(${sql.json({status:'New',notes:id})}) returning id,company_id`;
   assert.equal(job.company_id,id);
   await customers.link(1,id,customer.id,job.id);
   await sql`insert into service_dashboard_preferences(user_id,widgets) values('same-user','[]')`;
   await sql`insert into native_gateway_links(id,contents) values(1,'[]')`;
   await sql`insert into service_assignment_options(kind,name) values('person','Same name')`;
   const layout=await layouts.manage(1,{action:'save',name:id,document:{version:1,booth:{w:720,h:480},labels:true,items:[]}});
   const quote=await quotes.save(1,{id:randomUUID(),version:0,customerId:customer.id,name:id,contact:{name:'Synthetic',email:'',phone:'',address:''},document:{schemaVersion:1,widthIn:480,heightIn:840,shoreline:'natural',customerName:'Synthetic',items:[]}});
   const image=await sharp({create:{width:3,height:3,channels:3,background:'#fff'}}).png().toBuffer();
   const map=await maps.save(1,{action:'prepare',name:id,contentType:'image/png',sizeBytes:image.length,imageWidth:3,imageHeight:3,sourceKind:'plan'});
   await maps.upload(1,map.id,image,'image/png');await maps.save(1,{action:'complete',id:map.id});
   const [asset]=await sql`insert into native_gateway_assets(id,filename,temporary_filename,content_type,expected_size,owner_user_id,ready) values(${randomUUID()},${id},${id},'image/png',1,'same-user',true) returning id`;
   fixture[id]={customer:customer.id,job:job.id,layout:layout.id,quote:quote.id,map:map.id,asset:asset.id};
  });
  for(const id of [lake,demo])await withCompany(id,async()=>{
   const other=fixture[id===lake?demo:lake];
   assert.equal((await customers.list(1,id,'','all',0)).total,1);
   await assert.rejects(customers.detail(1,id,other.customer),{status:404});
   await assert.rejects(layouts.load(1,other.layout),{status:404});
   await assert.rejects(quotes.get(1,other.quote),{status:404});
   await assert.rejects(maps.image(1,other.map),{status:404});
   assert.equal((await sql`select * from service_jobs where id=${other.job}`).length,0);
   assert.equal((await sql`update service_jobs set version=99 where id=${other.job} returning id`).length,0);
   assert.equal((await sql`delete from native_gateway_assets where id=${other.asset} returning id`).length,0);
   await assert.rejects(sql`insert into service_jobs(company_id,data) values(${id===lake?demo:lake},'{}')`,{code:'42501'});
   await assert.rejects(sql`insert into repair_order_lines(id,order_id,position,title,status) values(${randomUUID()},${other.job},999,'Foreign link','New')`,{code:'23503'});
   assert.equal((await sql`select * from service_dashboard_preferences`).length,1);
   assert.equal((await kyselyDb.selectFrom('serviceJobs').selectAll().execute()).length,1);
   const scheduler=schedulerHandler(sql,async()=>1);
   const response=await scheduler(new Request('https://example.invalid/_api/dock/schedules'));assert.equal(response.status,200,await response.clone().text());
   const schedules=await response.json();if(id===demo)assert.equal(schedules.schedules[0].name,'Demo crew');
   const foreignSchema=id===demo?'dock_scheduler_lakeview':'dock_scheduler_00000000000040008000000000000002';
   assert.equal((await sql.unsafe(`select * from ${foreignSchema}.scheduler_schedules`)).length,0);
   await assert.rejects(platform.toolAccess(1,id===lake?demo:lake,'customers'),{status:403});
  });
  await withCompany(demo,async()=>{await assert.rejects(platform.toolAccess(2,demo,'customers'),{status:403});});
  await Promise.all(Array.from({length:30},(_,i)=>withCompany(i%2?lake:demo,async()=>{const id=currentCompanyId();await new Promise(r=>setTimeout(r,i%5));assert.deepEqual((await sql`select company_id from service_jobs`).map(x=>x.company_id),[id]);assert.equal((await kyselyDb.selectFrom('serviceJobs').selectAll().execute())[0].companyId,id);}))); 
  await withCompany(null,async()=>{clients.push(companyDatabase());assert.equal((await sql`select * from service_jobs`).length,0);await assert.rejects(sql`insert into service_jobs(data) values('{}')`);});
  const before=(await admin`select version from platform_entitlements where company_id=${demo} and tool_key='mapping'`)[0];
  await withCompany(null,()=>platform.setEntitlement(1,demo,{toolKey:'mapping',status:'disabled',version:before.version}));
  await withCompany(demo,async()=>{await assert.rejects(maps.list(1),{status:403});});
  await withCompany(lake,async()=>assert.equal((await maps.list(1)).maps.length,1));
 }finally{
  for(const client of new Set(clients))await client.end({timeout:1});
  process.env=oldEnv;await admin.end();await root.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);await root.unsafe(`DROP ROLE IF EXISTS ${role}`);await root.end();
 }
});
