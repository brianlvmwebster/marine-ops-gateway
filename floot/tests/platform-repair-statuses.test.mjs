import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {jobStatuses,storedStatusSchema,workflowInput,nextStep} from '../helpers/workflowModel.tsx';
import {applyJobWorkflow} from '../helpers/applyJobWorkflow.tsx';
import {completeReviewedJob} from '../helpers/serviceReview.tsx';
import {emptyJob} from '../helpers/jobModel.tsx';
import {roStatus,mergeROValues} from '../platform/ro-update.ts';

test('orders and lines share five canonical statuses and reject obsolete workflow choices',()=>{
 assert.deepEqual(jobStatuses,['New','In Progress','Awaiting Parts','Done','Canceled']);
 for(const [old,next] of Object.entries({Scheduled:'New',Pending:'New',Onsite:'In Progress','In progress':'In Progress','Awaiting parts':'Awaiting Parts',Ready:'Done',Completed:'Done',Cashiered:'Done','Ready to Cashier':'Done',Cancelled:'Canceled'})) {
  assert.equal(storedStatusSchema.parse(old),next);
  assert.equal(workflowInput.safeParse({id:randomUUID(),version:1,status:old}).success,false);
 }
 for(const status of jobStatuses)assert.equal(workflowInput.safeParse({id:randomUUID(),version:1,status}).success,true);
 assert.equal(nextStep('New').status,'In Progress');
 assert.equal(nextStep('In Progress').status,'Awaiting Parts');
 assert.equal(nextStep('Awaiting Parts').status,'Done');
 assert.equal(nextStep('Done'),undefined);
 for(const line of [false,true]){
  assert.equal(roStatus('Not Ready - Waiting for Parts to PO',line),'Awaiting Parts');
  assert.equal(roStatus('Ready to Cashier',line),'Done');
  assert.equal(roStatus('No Activity',line),'New');
  assert.equal(roStatus('Customer Declined',line),'Canceled');
 }
 assert.equal(mergeROValues({status:'In Progress'},{status:'New'},{status:'Scheduled'}).values.status,'In Progress');
 assert.equal(mergeROValues({status:'Done'},{status:'Done'},{status:'Cashiered'}).conflict,false);
});
test('reviewed Done records remain locked without a sixth status',()=>{
 const input={id:randomUUID(),version:1,pickupContactConfirmed:true,lightspeedClosedConfirmed:true,note:''};
 const job=completeReviewedJob({...emptyJob,status:'Done'},input,{userId:'test',isServiceAdmin:true});
 assert.equal(job.status,'Done');assert.ok(job.adminReview);
 assert.throws(()=>applyJobWorkflow(job,{id:input.id,version:1,status:'New'},[]),/locked/);
 assert.throws(()=>completeReviewedJob(job,input,{userId:'test',isServiceAdmin:true}));
});
test('status migration preserves review metadata, advances versions once and rejects removed line states',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const root=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}}),schema='statuses_'+randomUUID().replaceAll('-','');
 await root.unsafe('create schema '+schema);
 const db=postgres(process.env.TEST_DATABASE_URL,{max:1,connection:{search_path:schema},onnotice:()=>{}});
 try{
  await db`create table service_jobs(id uuid primary key,data jsonb not null,version integer not null default 1)`;
  await db`create table repair_order_lines(id uuid primary key,order_id uuid,status text default 'Pending',notes text, constraint repair_order_lines_status_check check(status in ('Pending','In progress','Done','Ready to Cashier','Cashiered','Cancelled')))`;
  const id=randomUUID(),review={completedBy:'test'};
  await db`insert into service_jobs values(${id},${db.json({status:'Completed',adminReview:review,notes:'Keep'})},1)`;
  for(const status of ['Pending','In progress','Done','Ready to Cashier','Cashiered','Cancelled'])await db`insert into repair_order_lines values(${randomUUID()},${id},${status},'Keep source notes')`;
  const migration=await readFile(new URL('../migrations/029-repair-order-statuses.sql',import.meta.url),'utf8');
  await db.unsafe(migration);
  const [job]=await db`select * from service_jobs`;assert.equal(job.data.status,'Done');assert.deepEqual(job.data.adminReview,review);assert.equal(job.version,2);assert.equal(job.data.notes,'Keep');
  const lines=await db`select * from repair_order_lines`;assert.ok(lines.every(l=>jobStatuses.includes(l.status)&&l.notes==='Keep source notes'));
  await db.unsafe(migration);
  await db.unsafe(await readFile(new URL('../migrations/025-repair-order-cashiering-status.sql',import.meta.url),'utf8'));
  assert.equal((await db`select version from service_jobs`)[0].version,2);
  await assert.rejects(db`insert into repair_order_lines values(${randomUUID()},${id},'Pending','')`);
  for(const status of jobStatuses)await db`insert into repair_order_lines values(${randomUUID()},${id},${status},'')`;
 }finally{await db.end();await root.unsafe('drop schema '+schema+' cascade');await root.end();}
});
