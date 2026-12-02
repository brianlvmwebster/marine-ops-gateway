import {currentCompanyId,lakeviewCompany} from '../platform/company-context';
import {platformDatabase} from '../platform/database';
import {sql} from 'kysely';
import {db} from './db';
export async function isServiceAdmin(userId:string){
 if(process.env.APP_ENV==='production'&&currentCompanyId()!==lakeviewCompany){const match=/^company:([a-f0-9-]{36}):user:(\d+)$/.exec(userId);if(!match||match[1]!==currentCompanyId())return false;return !!(await platformDatabase()`select 1 from platform_memberships where company_id=${currentCompanyId()} and user_id=${Number(match[2])} and status='active' and role in ('owner','admin')`).length;}
 const result=await sql`select 1 from service_access_roles where user_id=${userId} and role='service_admin'`.execute(db);
 return result.rows.length>0;
}