import {randomBytes} from 'node:crypto';
import {PlatformError} from '../platform/policy.ts';
export function companyLoginStore(db:any){return {
 async begin(hash:string){await db`insert into microsoft_login_states(state_hash,expires_at) values(${hash},now()+interval '10 minutes')`;},
 async consume(hash:string){return (await db`delete from microsoft_login_states where state_hash=${hash} and expires_at>now() returning state_hash`).length===1;},
 async session(provider:string,subject:string,email:string|null){return db.begin(async(tx:any)=>{
  let [identity]=await tx`select user_id from platform_identities where provider=${provider} and subject=${subject}`;
  if(!identity){
   if(!email)return null;
   await tx`select pg_advisory_xact_lock(hashtextextended(${email},0))`;
   const users=await tx`select id from users where lower(email)=${email}`;
   if(users.length!==1)return null;
   const user=users[0].id;
   const [policy]=await tx`select * from platform_login_policy where user_id=${user} for update`;
   if(!policy?.[provider])return null;
   if(!(await tx`select 1 from platform_memberships m join platform_companies c on c.id=m.company_id where m.user_id=${user} and m.status='active' and c.status='active'`).length)return null;
   // Never silently rebind an existing provider to a different identity.
   const existing=await tx`select subject from platform_identities where user_id=${user} and provider=${provider}`;
   if(existing.length&&existing[0].subject!==subject)return null;
   await tx`insert into platform_identities(provider,subject,user_id) values(${provider},${subject},${user}) on conflict do nothing`;
   [identity]=await tx`select user_id from platform_identities where provider=${provider} and subject=${subject} and user_id=${user}`;
   if(!identity)return null;
  }
  const [policy]=await tx`select * from platform_login_policy where user_id=${identity.user_id} for update`;
  if(!policy?.[provider])return null;
  if(!(await tx`select 1 from platform_memberships m join platform_companies c on c.id=m.company_id where m.user_id=${identity.user_id} and m.status='active' and c.status='active' union all select 1 from platform_operators where user_id=${identity.user_id}`).length)return null;
  const id=randomBytes(32).toString('base64url'),now=Date.now();
  await tx`insert into sessions(id,user_id,login_provider,expires_at) values(${id},${identity.user_id},${provider},now()+interval '1 day')`;
  return {id,createdAt:now,lastAccessed:now};
 });}
};}
export async function checkCompanySession(db:any,id:string,user:number){
 const [row]=await db`select s.login_provider,p.microsoft,p.google from sessions s join platform_login_policy p on p.user_id=s.user_id where s.id=${id} and s.user_id=${user} and s.expires_at>now()`;
 if(!row||!['microsoft','google'].includes(row.login_provider)||!row[row.login_provider])throw new PlatformError(401,'Sign in with an approved provider.');
 const access=await db`select 1 from platform_memberships m join platform_companies c on c.id=m.company_id where m.user_id=${user} and m.status='active' and c.status='active' union all select 1 from platform_operators where user_id=${user}`;
 if(!access.length)throw new PlatformError(403,'Company access is unavailable.');
}
