import {currentCompanyId,lakeviewCompany} from '../platform/company-context';
import {companySession} from '../production/company-session';
import {platformDatabase} from '../platform/database';
import {CookieName} from './getSetServerSession';
import {stagingOnly} from '../staging/config';
import {sql} from 'kysely';
import {db} from './db';
import {getServerUserSession} from './getServerUserSession';
import {GatewayAccessError,companyMicrosoftSubject,requireGatewayOrigin} from './gatewayPolicy';
export type NativeGatewayAccess={userId:string;email:string;role:'admin'|'user';authUserId:number;displayName:string;preview:boolean};
type Member={email:string;role:'admin'|'user';serviceUserId:string|null;authUserId:number|null};
export async function nativeMemberForMicrosoftUser(user:{id:number;email:string;displayName:string}):Promise<NativeGatewayAccess>{
 const account=await db.selectFrom('oauthAccounts').select('providerUserId').where('userId','=',user.id).where('provider','=','microsoft').executeTakeFirst();
 if(!account||!companyMicrosoftSubject(account.providerUserId))throw new GatewayAccessError('Use your Lakeview company Microsoft account.',403);
 return db.transaction().execute(async trx=>{
  const result=await sql<Member>`select email,role,service_user_id,auth_user_id from native_gateway_members where email=${user.email.toLowerCase()} and enabled for update`.execute(trx);
  const member=result.rows[0];if(!member)throw new GatewayAccessError('Your company account needs gateway administrator approval.',403);
  if(member.authUserId!==null&&member.authUserId!==user.id)throw new GatewayAccessError('Account identity changed. Contact the gateway administrator.',403);
  const userId=member.serviceUserId||'microsoft:'+account.providerUserId;
  await sql`update native_gateway_members set auth_user_id=${user.id},service_user_id=${userId} where email=${member.email}`.execute(trx);
  return {userId,email:member.email,role:member.role,authUserId:user.id,displayName:user.displayName,preview:false};
 });
}
export async function nativeGatewayAccess(request:Request):Promise<NativeGatewayAccess>{
 requireGatewayOrigin(request);
 if(process.env.APP_ENV==='production'){
  try{
   const {user}=await companySession(request);
   const companyId=currentCompanyId();
   const [member]=await platformDatabase()`select m.role,u.email,n.service_user_id,n.enabled,n.role as legacy_role from platform_memberships m join users u on u.id=m.user_id join platform_companies c on c.id=m.company_id left join native_gateway_members n on n.auth_user_id=m.user_id where m.user_id=${user.id} and m.company_id=${companyId} and m.status='active' and c.status='active'`;
   if(!member)throw new GatewayAccessError('Company membership required.',403);
   if(companyId===lakeviewCompany&&(!member.enabled||!member.service_user_id))throw new GatewayAccessError('Lakeview gateway approval required.',403);
   const userId=companyId===lakeviewCompany&&member.service_user_id?member.service_user_id:'company:'+companyId+':user:'+user.id;
   return {userId,email:member.email,role:companyId===lakeviewCompany?member.legacy_role:['owner','admin'].includes(member.role)?'admin':'user',authUserId:user.id,displayName:user.displayName,preview:false};
  }catch(error){if(error instanceof GatewayAccessError)throw error;throw new GatewayAccessError();}
 }
 if(process.env.APP_ENV==='staging'){
  stagingOnly();
  const {user}=await getServerUserSession(request).catch(()=>{throw new GatewayAccessError();});
  const result=await sql<Member>`select email,role,service_user_id,auth_user_id from native_gateway_members where auth_user_id=${user.id} and enabled`.execute(db);
  const member=result.rows[0];if(!member?.serviceUserId)throw new GatewayAccessError('Staging membership is disabled.',403);
  return {userId:member.serviceUserId,email:member.email,role:member.role,authUserId:user.id,displayName:user.displayName,preview:false};
 }
 // A valid native session must pass company-tenant and current whitelist checks on every request.
 if((request.headers.get('cookie')||'').includes(CookieName+'=')){
  try{const {user}=await getServerUserSession(request);return await nativeMemberForMicrosoftUser(user);}catch(error){if(error instanceof GatewayAccessError)throw error;throw new GatewayAccessError();}
 }
 if(process.env.APP_ENV==='production')throw new GatewayAccessError();
 // Floot preview uses the already-authorized project viewer; public deployments have no viewer.
 const {getViewer}=await import('@floot/viewer');const viewer=getViewer();
 if(viewer){const result=await sql<Member>`select email,role,service_user_id,auth_user_id from native_gateway_members where service_user_id=${viewer.userId} and enabled`.execute(db);const member=result.rows[0];if(member)return {userId:viewer.userId,email:viewer.email,role:member.role,authUserId:0,displayName:'Floot preview',preview:true};}
 throw new GatewayAccessError();
}
export async function nativeGatewayAdmin(request:Request){const access=await nativeGatewayAccess(request);if(access.role!=='admin')throw new GatewayAccessError('Gateway administrator access required.',403);return access;}
