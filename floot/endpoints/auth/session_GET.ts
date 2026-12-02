import {companySession} from '../../production/company-session';
import {PlatformError} from '../../platform/policy';
import {nativeGatewayAccess} from '../../helpers/nativeGatewayAccess';
import {getServerUserSession} from '../../helpers/getServerUserSession';
import {setServerSession} from '../../helpers/getSetServerSession';
import {gatewayJson,gatewayFailure} from '../../helpers/gatewayResponse';
export async function handle(request:Request){try{if(process.env.APP_ENV==='production'){const {user,session}=await companySession(request);const response=gatewayJson({user});await setServerSession(response,{id:session.id,createdAt:session.createdAt,lastAccessed:Date.now()});return response;}const access=await nativeGatewayAccess(request);const response=gatewayJson({user:{id:access.authUserId,email:access.email,displayName:access.displayName,avatarUrl:null,role:access.role}});if(!access.preview){const {session}=await getServerUserSession(request);await setServerSession(response,{id:session.id,createdAt:session.createdAt,lastAccessed:Date.now()});}return response;}catch(error){if(error instanceof PlatformError)return Response.json({error:error.message},{status:error.status});return gatewayFailure(error);}}
