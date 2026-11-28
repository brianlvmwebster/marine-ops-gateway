import {SignJWT,importPKCS8} from 'jose';
import {randomUUID} from 'node:crypto';
import {AppError} from '../scheduler/helpers/dockErrors';
const secret='marine-ops-production-dock-outlook';
const mailbox='brian@lakeviewwebster.com';
const scopes='openid profile email offline_access User.Read Calendars.ReadWrite.Shared';
export const dockOutlookScopes=scopes;
let cached:{token:string;expires:number}|undefined;
async function cloudToken(){
 const r=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'},signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw new AppError('Outlook credential storage is unavailable.',503);return (await r.json()).access_token;
}
async function secretRequest(suffix:string,method='GET',body?:unknown){
 const r=await fetch('https://secretmanager.googleapis.com/v1/projects/marine-ops/secrets/'+secret+suffix,{method,headers:{Authorization:'Bearer '+await cloudToken(),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw new AppError('Connect Outlook as Brian to enable dock crew appointments.',424);return r.json();
}
export async function saveDockOutlookToken(token:any){
 if(typeof token.refresh_token!=='string'||typeof token.access_token!=='string')throw new Error('Microsoft did not provide offline calendar access.');
 const permissions=new Set(String(token.scope||'').toLowerCase().split(' '));
 if(!permissions.has('calendars.readwrite.shared'))throw new Error('Shared calendar permission was not granted.');
 const r=await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(10000)});
 const me=await r.json();if(!r.ok||![me.mail,me.userPrincipalName].some(x=>typeof x==='string'&&x.toLowerCase()===mailbox))throw new Error('Connect brian@lakeviewwebster.com for dock crew calendar access.');
 const value={refreshToken:token.refresh_token,email:mailbox};
 await secretRequest(':addVersion','POST',{payload:{data:Buffer.from(JSON.stringify(value)).toString('base64')}});
 cached={token:token.access_token,expires:Date.now()+Number(token.expires_in||3600)*1000};
}
export async function dockOutlookToken(){
 if(process.env.APP_ENV!=='production')throw new AppError('Outlook is unavailable in this environment.',503);
 if(cached&&cached.expires>Date.now()+120000)return cached.token;
 const result=await secretRequest('/versions/latest:access');let stored:any;
 try{stored=JSON.parse(Buffer.from(result.payload.data,'base64').toString());}catch{throw new AppError('Reconnect Outlook.',424);}
 if(stored.email!==mailbox||!stored.refreshToken)throw new AppError('Connect Outlook as Brian.',424);
 const authority='https://login.microsoftonline.com/5b007bab-2109-468d-ac89-c12281d41515/oauth2/v2.0/token';
 const id=process.env.MICROSOFT_CLIENT_ID!;
 const assertion=await new SignJWT({}).setProtectedHeader({alg:'PS256',typ:'JWT','x5t#S256':process.env.MICROSOFT_CERTIFICATE_THUMBPRINT!}).setIssuer(id).setSubject(id).setAudience(authority).setJti(randomUUID()).setIssuedAt().setExpirationTime('5m').sign(await importPKCS8(process.env.MICROSOFT_PRIVATE_KEY!,'PS256'));
 const r=await fetch(authority,{method:'POST',body:new URLSearchParams({client_id:id,grant_type:'refresh_token',refresh_token:stored.refreshToken,scope:scopes,client_assertion_type:'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',client_assertion:assertion}),signal:AbortSignal.timeout(15000)});
 const token=await r.json();if(!r.ok)throw new AppError('Outlook authorization expired. Reconnect Outlook.',424);
 // Refresh may omit a replacement refresh token; retain the still-valid grant.
 await saveDockOutlookToken({...token,refresh_token:token.refresh_token||stored.refreshToken});
 return cached!.token;
}
