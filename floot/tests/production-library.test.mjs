import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {dockLibrary} from '../production/dock-library.ts';
import {dockQuoteStore} from '../platform/dock-quotes.ts';
import {LAKEVIEW_ID} from '../platform/policy.ts';
const document={schemaVersion:1,widthIn:480,heightIn:840,shoreline:'natural',customerName:'Synthetic Customer',items:[],worksheet:{schemaVersion:1,linked:false,customerName:'Synthetic Customer',items:[],discount:0,discount2:0,discount3:0,discountCaptions:['Standard','Preferred','Special'],laborDescription:'',laborAmount:0,taxRate:6.25,excludeSalesTax:false,pricing:{missingPrices:false,columns:[{label:'Full retail',rate:0,partsBeforeDiscount:0,discountSavings:0,partsSubtotal:0,salesTax:0,materialsTotal:0,labor:0,total:0}]}}};
test('library and customer quotes share records, links, metadata and atomic versions',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const schema='test_library_'+Date.now(),setup=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}});await setup.unsafe(`create schema ${schema}`);await setup.end();
 const db=postgres(process.env.TEST_DATABASE_URL,{connection:{search_path:schema},onnotice:()=>{}});
 try{
  await db`create table users(id integer primary key,email text,display_name text)`;
  await db`create table native_gateway_members(auth_user_id integer,role text,enabled boolean)`;
  await db`create table service_jobs(id uuid primary key,job_number integer,data jsonb)`;
  await db`insert into users values(1,'test@example.invalid','Synthetic Owner')`;
  await db`insert into native_gateway_members values(1,'admin',true)`;
  const conn=await db.reserve();try{for(const name of ['007-platform-foundation','008-customers','009-dock-quotes'])await conn.unsafe(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));}finally{conn.release();}
  const customerId=randomUUID();await db`insert into customers(id,company_id,first_name,last_name) values(${customerId},${LAKEVIEW_ID},'Synthetic','Customer')`;
  const handler=dockLibrary(db,async()=>1),url='https://example.invalid/_api/dock-library';
  const request=(path='',method='GET',body,version)=>handler(new Request(url+path,{method,headers:{Origin:'https://example.invalid','Content-Type':'application/json',...(version?{'If-Match':version}:{})},...(body?{body:JSON.stringify(body)}:{})}));
  const contact={name:document.customerName,email:'test@example.invalid',phone:'202-555-0123',address:'Synthetic address'};
  const created=await request('','POST',{name:'Synthetic - 11/28/2026',document,customerId,contact});assert.equal(created.status,201);const first=await created.json();assert.equal(first.version,'1');assert.equal(first.total,0);
  const oldStore=dockQuoteStore(db);const shared=await oldStore.get(1,first.id);assert.equal(shared.customer_id,customerId);assert.equal(shared.contact.email,contact.email);
  const update=await request('/'+first.id,'PUT',{name:'Renamed',document},'1');assert.equal(update.status,200);const second=await update.json();assert.equal(second.version,'2');assert.equal(second.customerId,customerId);assert.deepEqual(second.contact,contact);assert.equal(second.createdAt,first.createdAt);
  assert.equal((await request('/'+first.id,'PUT',{name:'Stale',document},'1')).status,409);
  assert.equal((await request('/'+first.id,'DELETE',undefined,'1')).status,409);
  assert.equal((await request('/'+first.id,'PUT',{name:'Reassign',document,customerId:null},'2')).status,409);
  const legacy=await oldStore.save(1,{id:first.id,version:2,customerId,name:'Customer panel save',contact,document});assert.equal(legacy.version,3);
  const listed=await (await request()).json();assert.equal(listed.quotes.length,1);assert.equal(listed.quotes[0].version,'3');
  assert.equal((await request('/'+first.id,'DELETE',undefined,'3')).status,200);assert.equal((await (await request()).json()).quotes.length,0);
  await db`update platform_entitlements set status='disabled' where tool_key='dock-builder'`;assert.equal((await request()).status,403);
 }finally{await db.end();const cleanup=postgres(process.env.TEST_DATABASE_URL,{onnotice:()=>{}});await cleanup.unsafe(`drop schema ${schema} cascade`);await cleanup.end();}
});
