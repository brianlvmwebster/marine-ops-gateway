import {currentCompanyId} from '../platform/company-context';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import superjson from 'superjson';
import {layoutActionSchema} from '../helpers/savedLayoutTypes';
import {gatewayJson,limitedGatewayBody} from '../helpers/gatewayResponse';
import {GatewayAccessError} from '../helpers/gatewayPolicy';
import {platformStore} from './store';
import {PlatformError,requireSameOrigin} from './policy';

const metadata=(row:any)=>({id:row.id,name:row.name,revision:row.revision,updatedAt:row.updated_at,updatedBy:row.updated_by});
export function layoutsStore(sql:any){
 const platform=platformStore(sql);
 const access=(actor:number)=>platform.toolAccess(actor,currentCompanyId(),'layouts');
 return {
  async list(actor:number){
   await access(actor);
   return (await sql`select id,name,revision,updated_at,updated_by from saved_layouts where company_id=${currentCompanyId()} order by updated_at desc,id`).map(metadata);
  },
  async load(actor:number,id:string){
   await access(actor);
   const [row]=await sql`select * from saved_layouts where company_id=${currentCompanyId()} and id=${id}`;
   if(!row)throw new PlatformError(404,'This layout no longer exists.');
   return {...metadata(row),document:row.document};
  },
  async manage(actor:number,input:unknown){
   await access(actor);
   const p=layoutActionSchema.parse(input);
   if(!(p.action==='save'&&!p.id)&&!p.revision)throw new PlatformError(400,'Reload the layout before updating it.');
   return sql.begin(async(tx:any)=>{
    const [user]=await tx`select email from users where id=${actor}`;
    if(!user)throw new PlatformError(403,'Company access is unavailable.');
    let rows;
    if(p.action==='save'&&!p.id){
     rows=await tx`insert into saved_layouts(id,company_id,name,document,updated_by) values(${randomUUID()},${currentCompanyId()},${p.name},${tx.json(p.document)},${user.email}) returning *`;
    }else if(p.action==='delete'){
     rows=await tx`delete from saved_layouts where company_id=${currentCompanyId()} and id=${p.id} and revision=${p.revision} returning *`;
    }else if(p.action==='rename'){
     rows=await tx`update saved_layouts set name=${p.name},revision=revision+1,updated_at=now(),updated_by=${user.email} where company_id=${currentCompanyId()} and id=${p.id} and revision=${p.revision} returning *`;
    }else{
     rows=await tx`update saved_layouts set name=${p.name},document=${tx.json(p.document)},revision=revision+1,updated_at=now(),updated_by=${user.email} where company_id=${currentCompanyId()} and id=${p.id!} and revision=${p.revision!} returning *`;
    }
    if(!rows.length)throw new PlatformError(409,'This layout was changed or deleted by someone else. Load the latest version, or save your work as a new layout.');
    const row=rows[0];
    await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values(${actor},${currentCompanyId()},${'layout.'+p.action},${tx.json({id:row.id,revision:row.revision})})`;
    return p.action==='delete'?{id:row.id}:metadata(row);
   });
  }
 };
}
export function layoutsHandler(store:ReturnType<typeof layoutsStore>,auth:(request:Request)=>Promise<number>){return async(request:Request)=>{
 try{
  let actor;try{actor=await auth(request);}catch{throw new PlatformError(401,'Sign in to continue.');}
  const url=new URL(request.url);
  if(request.method==='GET'&&url.pathname==='/_api/layouts/list')return gatewayJson(await store.list(actor));
  if(request.method==='GET'&&url.pathname==='/_api/layouts/load')return gatewayJson(await store.load(actor,z.uuid().parse(url.searchParams.get('id'))));
  if(request.method==='POST'&&url.pathname==='/_api/layouts/manage'){
   requireSameOrigin(request);
   const text=await limitedGatewayBody(request,4000000);
   let input;try{input=superjson.parse(text);}catch{throw new PlatformError(400,'Invalid layout request.');}
   return gatewayJson(await store.manage(actor,input));
  }
  return gatewayJson({error:'Layout route not found.'},404);
 }catch(error){
  if(error instanceof PlatformError||error instanceof GatewayAccessError)return gatewayJson({error:error.message},error.status);
  if(error instanceof z.ZodError)return gatewayJson({error:'Check the layout fields.'},400);
  console.error('Layout operation failed');return gatewayJson({error:'Layout service unavailable.'},503);
 }
};}
