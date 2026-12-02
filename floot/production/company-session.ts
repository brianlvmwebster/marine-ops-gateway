import {companyHostAccess} from './company-routing';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {platformDatabase} from '../platform/database.ts';
import {checkCompanySession} from './company-login-store.ts';
import {requireSameOrigin,PlatformError} from '../platform/policy.ts';
export async function companySession(request:Request){
 if(request.method!=='GET'&&request.method!=='HEAD')requireSameOrigin(request);
 let session;try{session=await getServerUserSession(request);}catch{throw new PlatformError(401,'Sign in to continue.');}
 if(process.env.APP_ENV==='production'){await checkCompanySession(platformDatabase(),session.session.id,session.user.id);await companyHostAccess(platformDatabase(),request,session.user.id);}
 return session;
}
