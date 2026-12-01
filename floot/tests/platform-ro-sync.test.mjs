import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {roExportRows,roColumns} from '../helpers/roExport.ts';
import {mergeROValues,roDate,roStatus} from '../platform/ro-update.ts';
import {importUpdatesHandler,importUpdatesStore} from '../platform/import-updates.ts';
import {LAKEVIEW_ID} from '../platform/policy.ts';

const origin='https://example.invalid';
const request=(action,rows,id)=>new Request(`${origin}/_api/import-updates/ros/${action}?companyId=${LAKEVIEW_ID}`,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({rows,...(id?{id}:{})})});
const ro=(number='00012',fields={})=>Object.fromEntries(roColumns.ros.map(column=>[column,({'Repair Order':number,'RO Status':'No Activity','Status':'New Repair Order - No Activity','Date Created':'11/20/2026 1:30 PM','Date & Time Promised':'11/30/2026 10:00 AM','Customer First Name':'Synthetic','Customer Last Name':'Contact','Customer Phone 1':'5550100','Repair Order Notes':'Source notes','RO Category':'Dock Work',...fields})[column]||'']));
const job=(number='00012',id='001',fields={})=>Object.fromEntries(roColumns.jobs.map(column=>[column,({'Repair Order':number,'Job ID':id,'Job Title':'Inspect','Job Status':'No Activity',...fields})[column]||'']));
const bundle=()=>[{ros:[ro()],jobs:[job()]}];
test('RO export parsing preserves identifiers, handles spacer/title rows and rejects the wrong file',()=>{
 const headings=roColumns.jobs.flatMap(column=>['',column+' ']);
 const row=headings.map(heading=>heading?job()[heading.trim()]:'');
 assert.deepEqual(roExportRows([['Report'],headings,row],'jobs'),[job()]);
 assert.deepEqual(roExportRows([headings,row,row],'jobs'),[job()]);
 const different=[...row];different[headings.indexOf('Job Title ')]='Different';
 assert.equal(roExportRows([headings,row,different],'jobs').length,2);
 assert.throws(()=>roExportRows([headings,row],'ros'),/headings/);
 assert.throws(()=>roExportRows([roColumns.ros,roColumns.ros.map(column=>column==='Repair Order'?'bad':ro()[column])],'ros'),/invalid/);
});
test('RO source dates, statuses and three-way edits do not silently corrupt values',()=>{
 assert.equal(roDate('11/20/2026 1:30 PM'),'2026-11-20T18:30:00.000Z');
 assert.equal(roDate('11/20/26'),'2026-11-20T05:00:00.000Z');
 assert.throws(()=>roDate('02/30/2026'));assert.throws(()=>roDate('03/08/2026 2:30 AM'));
 assert.equal(roStatus('Cashiered',true),'Done');assert.equal(roStatus('Cashiered'),'Done');
 assert.throws(()=>roStatus('Unrecognized'));
 assert.equal(mergeROValues({notes:'Local'},{notes:'Original'},{notes:'Original'}).values.notes,'Local');
 assert.equal(mergeROValues({notes:'Local'},{notes:'Source change'},{notes:'Original'}).conflict,true);
});
test('combined RO sync requires both files and same-origin authenticated writes',async()=>{
 assert.equal((await importUpdatesHandler({},async()=>0)(request('check',bundle()))).status,401);
 const store={check:async(a,c,area,load)=>{const {roInputRows}=await import('../platform/ro-update.ts');roInputRows.parse(await load());}};
 const handler=importUpdatesHandler(store,async()=>1);
 assert.equal((await handler(request('check',[{ros:[ro()]}]))).status,400);
 const cross=request('check',bundle());cross.headers.set('Origin','https://outside.invalid');
 assert.equal((await handler(cross)).status,403);
});
test('combined sync is atomic, idempotent, preserves local edits and rejects stale previews', {skip:!process.env.TEST_DATABASE_URL},async()=>{
 const root=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}}),schema='ro_sync_'+randomUUID().replaceAll('-','');
 await root.unsafe('create schema '+schema);
 const db=postgres(process.env.TEST_DATABASE_URL,{max:1,connection:{search_path:schema},onnotice:()=>{}});
 try{
  await db.unsafe(await readFile(new URL('../staging/000-baseline.sql',import.meta.url),'utf8'));
  await db`create table native_gateway_members(auth_user_id integer,role text,enabled boolean)`;
  await db`insert into users(id,email,display_name) values(1,'owner@example.invalid','Owner'),(2,'member@example.invalid','Member')`;
  await db`insert into native_gateway_members values(1,'admin',true),(2,'user',true)`;
  for(const name of ['007-platform-foundation','008-customers','022-customer-company-name','010-customer-units','011-service-job-units','019-import-update-audit','021-repair-orders','024-repair-order-promised-at','025-repair-order-cashiering-status','026-ro-sync','029-repair-order-statuses'])await db.unsafe(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
  const customer=randomUUID(),unitId=randomUUID();
  await db`insert into customers(id,company_id,source_system,source_number,last_name) values(${customer},${LAKEVIEW_ID},'lightspeed','0007','Synthetic')`;
  await db`insert into customer_units(id,company_id,customer_id,make,vin) values(${unitId},${LAKEVIEW_ID},${customer},'Test','TESTVIN')`;
  let actor=1;const handler=importUpdatesHandler(importUpdatesStore(db),async()=>actor);
  const check=async(rows)=>{const response=await handler(request('check',rows));assert.equal(response.status,200,await response.clone().text());return response.json();};
  const apply=(rows,id)=>handler(request('apply',rows,id));
  actor=2;assert.equal((await handler(request('check',bundle()))).status,403);actor=1;
  const first=await check(bundle());assert.equal(first.run.summary.added,1);
  assert.equal((await db`select count(*)::int as n from service_jobs`)[0].n,0);
  assert.equal((await apply(bundle(),first.run.id)).status,200);
  assert.equal((await apply(bundle(),first.run.id)).status,200);
  const [saved]=await db`select * from service_jobs`;assert.equal(saved.data.ro,'00012');assert.equal(saved.data.firstName,'Synthetic');assert.equal(saved.calendar_eligible,false);
  assert.equal((await db`select count(*)::int as n from customer_unit_service_jobs`)[0].n,0);
  await db`insert into customer_service_jobs(job_id,company_id,customer_id) values(${saved.id},${LAKEVIEW_ID},${customer})`;
  await db`insert into customer_unit_service_jobs(job_id,company_id,unit_id) values(${saved.id},${LAKEVIEW_ID},${unitId})`;
  await db`update customer_units set status='archived' where id=${unitId}`;
  assert.equal((await db`select count(*)::int as n from repair_order_lines`)[0].n,1);
  assert.equal((await check(bundle())).run.status,'unchanged');
  await db`update service_jobs set data=jsonb_set(data,'{notes}','"Local edit"'::jsonb),version=version+1`;
  assert.equal((await check(bundle())).run.status,'unchanged');
  const conflict=bundle();conflict[0].ros[0]['Repair Order Notes']='Source edit';
  assert.equal((await check(conflict)).run.summary.conflicts,1);
  const update=bundle();update[0].jobs[0]['Job Status']='Cashiered';
  const preview=await check(update);assert.equal(preview.run.status,'pending');
  await db`update repair_order_lines set title='Edited while preview open'`;
  assert.equal((await apply(update,preview.run.id)).status,409);
  const fresh=await check(update);assert.equal((await apply(update,fresh.run.id)).status,200);
  assert.equal((await db`select data->>'notes' as notes from service_jobs`)[0].notes,'Local edit');
  const [line]=await db`select * from repair_order_lines`;assert.equal(line.status,'Cashiered');assert.equal(line.title,'Edited while preview open');
  const dup=bundle();dup[0].jobs.push(job('00012','001',{'Job Title':'Conflicting duplicate'}));
  assert.equal((await check(dup)).run.summary.conflicts,1);
  const orphan=bundle();orphan[0].jobs.push(job('00999'));assert.equal((await check(orphan)).run.summary.conflicts,1);
  assert.equal((await db`select unit_id from customer_unit_service_jobs where job_id=${saved.id}`)[0].unit_id,unitId);
  assert.equal((await db`select customer_id from customer_service_jobs where job_id=${saved.id}`)[0].customer_id,customer);
  const partial=bundle();partial[0].ros.push(ro('00013'));partial[0].jobs.push(job('00013'));
  const valid=await check(partial);assert.equal(valid.run.summary.added,1);
  // A database rejection during apply rolls back every RO and line, leaving the audit pending.
  await db.unsafe("alter table repair_order_lines add constraint synthetic_rejection check (title <> 'Inspect') not valid");
  assert.equal((await apply(partial,valid.run.id)).status,503);
  assert.equal((await db`select count(*)::int as n from service_jobs`)[0].n,1);
  assert.equal((await db`select status from import_update_runs where id=${valid.run.id}`)[0].status,'pending');
  await db.unsafe('alter table repair_order_lines drop constraint synthetic_rejection');
  assert.equal((await apply(partial,valid.run.id)).status,200);
 }finally{await db.end();await root.unsafe('drop schema '+schema+' cascade');await root.end();}
});
