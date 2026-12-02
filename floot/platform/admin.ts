import {z} from 'zod';
import {subdomainSchema} from './company-address';
const profileSchema=z.object({name:z.string().trim().min(1).max(120),subdomain:subdomainSchema,version:z.number().int().positive()}).strict();
import sharp from 'sharp';
import {PlatformError,requireSameOrigin} from './policy.ts';
const idSchema=z.uuid();
const memberSchema=z.object({email:z.string().trim().toLowerCase().max(254).pipe(z.email()),role:z.enum(['owner','admin','member']),status:z.enum(['active','suspended']),version:z.number().int().nonnegative(),microsoft:z.boolean(),google:z.boolean(),policyVersion:z.number().int().nonnegative()}).strict().refine(v=>v.microsoft||v.google);
async function bytes(r:Request,max:number){const reader=r.body?.getReader();if(!reader)throw new PlatformError(400,'Request body required.');let size=0;const chunks:Uint8Array[]=[];try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new PlatformError(413,'File is too large.');}chunks.push(value);}}finally{reader.releaseLock();}return Buffer.concat(chunks);}
export function companyAdminStore(db:any){
 async function operator(tx:any,actor:number){if(!(await tx`select user_id from platform_operators where user_id=${actor}`).length)throw new PlatformError(403,'Platform operator access required.');}
 return {
  async profile(actor:number,company:string,input:z.infer<typeof profileSchema>){const v=profileSchema.parse(input);return db.begin(async(tx:any)=>{
   await operator(tx,actor);await tx`select pg_advisory_xact_lock(hashtextextended(${v.subdomain},1))`;
   if((await tx`select id from platform_companies where subdomain=${v.subdomain} and id<>${company}`).length)throw new PlatformError(409,'That subdomain is already assigned.');
   const rows=await tx`update platform_companies set name=${v.name},subdomain=${v.subdomain},version=version+1 where id=${company} and version=${v.version} returning id,name,subdomain,version`;
   if(!rows.length)throw new PlatformError(409,'Company changed. Refresh before saving.');
   await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values(${actor},${company},'company.address_updated',${tx.json({subdomain:v.subdomain})})`;return rows[0];
  });},
  async policy(actor:number,email:string){await operator(db,actor);const rows=await db`select p.microsoft,p.google,p.version from platform_login_policy p join users u on u.id=p.user_id where lower(u.email)=${email}`;if(rows.length>1)throw new PlatformError(409,'Ambiguous login email.');return rows[0]||{microsoft:true,google:false,version:0};},
  async members(actor:number,company:string){await operator(db,actor);return db`select m.*,u.email,p.microsoft,p.google,p.version as policy_version from platform_memberships m join users u on u.id=m.user_id join platform_login_policy p on p.user_id=u.id where m.company_id=${company} order by u.email`;},
  async member(actor:number,company:string,input:z.infer<typeof memberSchema>){const v=memberSchema.parse(input);return db.begin(async(tx:any)=>{
   await operator(tx,actor);
   if(!(await tx`select id from platform_companies where id=${company} for update`).length)throw new PlatformError(404,'Company not found.');
   // Serialize provisioning for the same normalized email across companies.
   await tx`select pg_advisory_xact_lock(hashtextextended(${v.email},0))`;
   let users=await tx`select id from users where lower(email)=${v.email}`;
   if(users.length>1)throw new PlatformError(409,'This email has multiple identities. Resolve them before granting access.');
   if(!users.length)users=await tx`insert into users(email,display_name) values(${v.email},${v.email.split('@')[0]}) returning id`;
   const user=users[0].id;
   const [before]=await tx`select * from platform_memberships where company_id=${company} and user_id=${user}`;
   const [policy]=await tx`select * from platform_login_policy where user_id=${user} for update`;
   if((before?.version||0)!==v.version||(policy?.version||0)!==v.policyVersion)throw new PlatformError(409,'Access changed. Refresh before saving.');
   if(user===actor&&(v.status!=='active'||!v.microsoft))throw new PlatformError(409,'Keep your own access active with Microsoft enabled.');
   if(before?.role==='owner'&&before.status==='active'&&(v.role!=='owner'||v.status!=='active')){
    if((await tx`select user_id from platform_memberships where company_id=${company} and role='owner' and status='active'`).length<=1)throw new PlatformError(409,'Keep at least one active owner.');
   }
   await tx`insert into platform_memberships(company_id,user_id,role,status) values(${company},${user},${v.role},${v.status}) on conflict(company_id,user_id) do update set role=excluded.role,status=excluded.status,version=platform_memberships.version+1`;
   await tx`insert into platform_login_policy(user_id,microsoft,google) values(${user},${v.microsoft},${v.google}) on conflict(user_id) do update set microsoft=excluded.microsoft,google=excluded.google,version=platform_login_policy.version+1`;
   if(company==='00000000-0000-4000-8000-000000000001'){
    // Company roles never confer gateway-wide administration or Service Admin.
    await tx`insert into native_gateway_members(email,role,enabled,auth_user_id,service_user_id) values(${v.email},'user',${v.status==='active'},${user},${'platform:'+user}) on conflict(email) do update set enabled=excluded.enabled,auth_user_id=excluded.auth_user_id,service_user_id=coalesce(native_gateway_members.service_user_id,excluded.service_user_id)`;
   }
   // Changes take effect for already-signed-in users too.
   await tx`delete from sessions where user_id=${user}`;
   await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values(${actor},${company},'company.login_updated',${tx.json({userId:user,role:v.role,status:v.status,microsoft:v.microsoft,google:v.google})})`;
   return {saved:true};
  });},
  async logo(actor:number,company:string){const rows=await db`select c.logo from platform_companies c where c.id=${company} and (exists(select 1 from platform_operators where user_id=${actor}) or (c.status='active' and exists(select 1 from platform_memberships m where m.company_id=c.id and m.user_id=${actor} and m.status='active')))`;if(!rows[0]?.logo)throw new PlatformError(404,'Logo not found.');return rows[0].logo;},
  async saveLogo(actor:number,company:string,version:number,raw:Buffer){
   await operator(db,actor);
   let image:Buffer|null=null;
   if(raw.length){try{const input=sharp(raw,{limitInputPixels:16000000,animated:false});const info=await input.metadata();if(!['png','jpeg','webp'].includes(info.format||''))throw Error();image=await input.resize({width:1200,height:400,fit:'inside',withoutEnlargement:true}).png().toBuffer();}catch{throw new PlatformError(400,'Use a PNG, JPEG or WebP logo up to 2 MB.');}}
   return db.begin(async(tx:any)=>{await operator(tx,actor);const rows=await tx`update platform_companies set logo=${image},logo_version=logo_version+1,version=version+1 where id=${company} and logo_version=${version} returning logo_version`;if(!rows.length)throw new PlatformError(409,'Company changed. Refresh before saving.');await tx`insert into platform_audit(actor_user_id,company_id,action) values(${actor},${company},'company.logo_updated')`;return rows[0];});
  }
 };
}
export function companyAdminHandler(store:ReturnType<typeof companyAdminStore>,authenticate:(r:Request)=>Promise<number>){return async(r:Request)=>{try{
 const actor=await authenticate(r);const u=new URL(r.url),company=idSchema.parse(u.searchParams.get('companyId'));
 if(r.method==='GET'&&u.pathname==='/_api/company-admin/policy')return Response.json(await store.policy(actor,z.email().parse(u.searchParams.get('email'))));
 if(r.method==='GET'&&u.pathname==='/_api/company-admin/members')return Response.json(await store.members(actor,company));
 if(r.method==='GET'&&u.pathname==='/_api/company-admin/logo')return new Response(new Uint8Array(await store.logo(actor,company)),{headers:{'Content-Type':'image/png','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(r.method==='POST'){requireSameOrigin(r);
  if(u.pathname==='/_api/company-admin/profile'){if(!r.headers.get('content-type')?.startsWith('application/json'))throw new PlatformError(415,'JSON required.');return Response.json(await store.profile(actor,company,profileSchema.parse(JSON.parse((await bytes(r,8192)).toString()))));}
  if(u.pathname==='/_api/company-admin/member'){if(!r.headers.get('content-type')?.startsWith('application/json'))throw new PlatformError(415,'JSON required.');return Response.json(await store.member(actor,company,memberSchema.parse(JSON.parse((await bytes(r,8192)).toString()))));}
  if(u.pathname==='/_api/company-admin/logo')return Response.json(await store.saveLogo(actor,company,z.coerce.number().int().nonnegative().parse(u.searchParams.get('version')),await bytes(r,2097152)));
 }
 return Response.json({error:'Not found.'},{status:404});
 }catch(e){return Response.json({error:e instanceof PlatformError?e.message:e instanceof z.ZodError||e instanceof SyntaxError?'Check the submitted fields.':'Company administration is unavailable.'},{status:e instanceof PlatformError?e.status:e instanceof z.ZodError||e instanceof SyntaxError?400:503,headers:{'Cache-Control':'no-store'}});}};}

