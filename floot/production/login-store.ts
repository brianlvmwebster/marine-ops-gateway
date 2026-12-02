import {randomBytes} from 'node:crypto';
import type postgres from 'postgres';
export function loginStore(db:ReturnType<typeof postgres>){return {
 async begin(stateHash:string){await db.begin(async tx=>{
  await tx`delete from microsoft_login_states where expires_at < now()`;
  await tx`insert into microsoft_login_states(state_hash,expires_at) values(${stateHash},now()+interval '10 minutes')`;
 });},
 async consume(stateHash:string){return (await db`delete from microsoft_login_states where state_hash=${stateHash} and expires_at>now() returning state_hash`).length===1;},
 async session(providerUserId:string){return db.begin(async tx=>{
  const [member]=await tx`select u.id from oauth_accounts a join users u on u.id=a.user_id
   join native_gateway_members m on m.auth_user_id=u.id and lower(m.email)=lower(u.email)
   where a.provider='microsoft' and lower(a.provider_user_id)=${providerUserId} and m.enabled
   for update of m`;
  if(!member)return null;
  const [policy]=await tx`select microsoft from platform_login_policy where user_id=${member.id} for update`;if(!policy?.microsoft)return null;
  if(!(await tx`select 1 from platform_memberships m join platform_companies c on c.id=m.company_id where m.user_id=${member.id} and m.company_id='00000000-0000-4000-8000-000000000001' and m.status='active' and c.status='active'`).length)return null;
  const id=randomBytes(32).toString('base64url');const now=Date.now();
  await tx`insert into sessions(id,user_id,created_at,last_accessed,expires_at) values(${id},${member.id},now(),now(),now()+interval '1 day')`;
  return {id,createdAt:now,lastAccessed:now};
 });}
};}
