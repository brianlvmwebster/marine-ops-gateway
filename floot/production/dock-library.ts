import {currentCompanyId} from '../platform/company-context';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {dockQuoteStore,validateQuote,summarizeQuote} from '../platform/dock-quotes';
import {platformStore} from '../platform/store';
import {PlatformError,requireSameOrigin} from '../platform/policy';
import {readBody} from '../platform/customers';

// Both the customer quote panel and the full layout library share dock_quotes.
// Preserve linked customers and contact snapshots when the library renames/edits.
export function dockLibrary(sql:any,auth:(r:Request)=>Promise<number>){
 const store=dockQuoteStore(sql),platform=platformStore(sql);
 const record=(q:any)=>({...summarizeQuote({id:q.id,name:q.name,document:q.document,createdAt:new Date(q.created_at).toISOString(),updatedAt:new Date(q.updated_at).toISOString(),revision:q.version}),version:String(q.version),customerId:q.customer_id,contact:q.contact});
 return async(r:Request)=>{try{
  let actor;try{actor=await auth(r);}catch{throw new PlatformError(401,'Sign in to continue.');}
  await platform.toolAccess(actor,currentCompanyId(),'dock-builder');
  const url=new URL(r.url),match=url.pathname.match(/^\/_api\/dock-library(?:\/([^/]+))?$/);
  if(!match)return Response.json({error:'Not found.'},{status:404});
  const id=match[1]?z.uuid().parse(match[1]):null;
  if(r.method==='GET'&&!id){
   const cursor=z.coerce.number().int().min(0).max(100000).parse(url.searchParams.get('cursor')||0);
   const rows=await sql`select * from dock_quotes where company_id=${currentCompanyId()} order by id limit 26 offset ${cursor}`;
   return Response.json({quotes:rows.slice(0,25).map(record),cursor:rows.length>25?String(cursor+25):null});
  }
  if(r.method==='GET'&&id){const q=await store.get(actor,id);return Response.json({...record(q),document:q.document});}
  if(!['POST','PUT','DELETE'].includes(r.method)||(r.method==='POST'&&id)||(r.method!=='POST'&&!id))return Response.json({error:'Method not allowed.'},{status:405});
  requireSameOrigin(r);
  const version=r.method==='POST'?0:Number(r.headers.get('if-match'));
  if(r.method!=='POST'&&(!r.headers.get('if-match')||!Number.isSafeInteger(version)||version<1))throw new PlatformError(428,'Open the saved quote before editing it.');
  if(r.method==='DELETE'){
   await sql.begin(async(tx:any)=>{
    const rows=await tx`delete from dock_quotes where id=${id} and company_id=${currentCompanyId()} and version=${version} returning id`;
    if(!rows.length)throw new PlatformError(409,'Quote changed or was deleted. Refresh the library.');
    await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values(${actor},${currentCompanyId()},'dock_quote.deleted',${tx.json({id,version})})`;
   });return Response.json({deleted:true});
  }
  const body=await readBody(r,3*1024*1024),document=validateQuote(body.document);
  if(!document.configuration.worksheet?.pricing)throw new PlatformError(400,'Save the complete worksheet with this quote.');
  const before=id?await store.get(actor,id):null;
  const customerName=document.configuration.customerName||'Unnamed customer';
  const contact=body.contact||{...(before?.contact||{email:'',phone:'',address:''}),name:customerName};
  const customerId=body.customerId===undefined?before?.customer_id||null:body.customerId;
  const saved=await store.save(actor,{id:id||randomUUID(),version,customerId,name:body.name,contact,document});
  const q=saved;
  return Response.json({...record(q),document:q.document},{status:id?200:201});
 }catch(e){if(e instanceof PlatformError)return Response.json({error:e.message},{status:e.status});if(e instanceof z.ZodError)return Response.json({error:'Check the quote fields.'},{status:400});console.error('Layout library operation failed');return Response.json({error:'The layout library is temporarily unavailable.'},{status:503});}};
}
