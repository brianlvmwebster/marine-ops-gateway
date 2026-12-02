import {withCompany,currentCompanyId,lakeviewCompany} from '../platform/company-context';
import {companyRouting,companyForHost} from './company-routing';
import {LOGIN_ORIGIN,ADMIN_ORIGIN} from '../platform/company-address';
import {layoutPlannerProxy,plannerIdentityToken} from './layout-planner-proxy.mjs';
import {layoutsHandler,layoutsStore} from '../platform/layouts';
import {saveDockOutlookToken} from './dock-outlook-token';
import {productionObjects} from './storage';
import {gatewayImages} from './gateway-images';
import {dockLibrary} from './dock-library';
import {schedulerHandler} from '../platform/dock-scheduler';
import {mappingHandler,mappingStore} from '../platform/mapping';
import {jobPartsHandler,jobPartsStore} from '../platform/job-parts';
import {partsHandler,partsStore} from '../platform/parts';
import {unitsHandler,unitsStore} from '../platform/units';
import {stagingDockAsset} from '../staging/dock-assets';
import {dockQuotesHandler,dockQuoteStore} from '../platform/dock-quotes';
import {Hono} from 'hono';
import {saveStagingJob} from '../staging/save-job';
import {customersHandler,customersStore} from '../platform/customers.ts';
import {integrationApiHandler,integrationApiStore} from '../platform/integration-api.ts';
import {importUpdatesHandler,importUpdatesStore} from '../platform/import-updates';
import {repairOrdersHandler,repairOrdersStore} from '../platform/repair-orders';
import {serve} from '@hono/node-server';
import {serveStatic} from '@hono/node-server/serve-static';
import superjson from 'superjson';
import {productionOnly,productionRequestOrigin} from './config.ts';
import {companyLogin} from './company-login.mjs';
import {companyLoginStore} from './company-login-store.ts';
import {microsoftLogin,lakeviewTenant} from './microsoft-login.mjs';
import {loginStore} from './login-store.ts';
import {setServerSession} from '../helpers/getSetServerSession';
import {platformDatabase} from '../platform/database.ts';
import {platformStore} from '../platform/store.ts';
import {companyAdminHandler,companyAdminStore} from '../platform/admin.ts';
import {companySession} from '../production/company-session.ts';
import {platformHandler} from '../platform/http.ts';
import {nativeGatewayAccess} from '../helpers/nativeGatewayAccess';
productionOnly();
if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32)throw new Error('Session secret required');
const app=new Hono();
// The planner is isolated in its own Google project; every asset requires company/tool access.
if(process.env.LAYOUT_PLANNER_URL){
 const planner=layoutPlannerProxy({upstream:process.env.LAYOUT_PLANNER_URL,identityToken:plannerIdentityToken,authorize:async request=>{
  const access=await nativeGatewayAccess(request);
  await platformStore(platformDatabase()).toolAccess(access.authUserId,currentCompanyId(),'layouts');
  return access.authUserId;
 }});
 app.all('/layout-planner',c=>planner(c.req.raw));
 app.all('/layout-planner/*',c=>planner(c.req.raw));
}

// Keep same-origin form POST origins intact for CSRF checks; no-referrer makes them null.
app.use('*',async(c,next)=>{await next();c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');c.header('Referrer-Policy','same-origin');c.header('X-Frame-Options',['/_api/dock_builder/asset','/scheduler.html'].includes(c.req.path)?'SAMEORIGIN':'DENY');});
app.get('/health',c=>c.json({status:'ok',environment:'production',calendarSync:false}));
app.get('/ready',async c=>{await platformDatabase()`select 1 from platform_companies limit 1`;return c.json({ready:true});});
app.get('/maps',c=>c.redirect('/mapping'+new URL(c.req.url).search,308));
const logins=new Map([process.env.PUBLIC_ORIGIN!,process.env.VERIFICATION_ORIGIN,process.env.ADMIN_ORIGIN].filter((x):x is string=>!!x).map(origin=>[origin,microsoftLogin({tenantId:lakeviewTenant,origin,cookieName:'__session',clientId:process.env.MICROSOFT_CLIENT_ID!,sessionSecret:process.env.JWT_SECRET!,privateKey:process.env.MICROSOFT_PRIVATE_KEY!,certificateThumbprint:process.env.MICROSOFT_CERTIFICATE_THUMBPRINT!},{store:loginStore(platformDatabase()),setSession:setServerSession,saveDockOutlookToken})]));
app.get('/_api/auth/microsoft_login_authorize',async c=>{if(new URL(c.req.url).searchParams.get('calendar')==='1'){const actor=(await nativeGatewayAccess(c.req.raw)).authUserId;await platformStore(platformDatabase()).toolAccess(actor,'00000000-0000-4000-8000-000000000001','dock-scheduler');}return logins.get(new URL(c.req.url).origin)!.authorize(c.req.raw);});
app.get('/_api/auth/microsoft_login_callback',c=>logins.get(new URL(c.req.url).origin)!.callback(c.req.raw));
const routing=companyRouting(platformDatabase(),companySession,setServerSession,process.env.JWT_SECRET!);
for(const path of ['company-entry','company-transfer','company-transfer-callback'])app.get('/_api/auth/'+path,c=>routing(c.req.raw));
const companyLogins=new Map<string,ReturnType<typeof companyLogin>>();
for(const origin of [process.env.PUBLIC_ORIGIN,process.env.VERIFICATION_ORIGIN,process.env.ADMIN_ORIGIN,process.env.LOGIN_ORIGIN].filter((v):v is string=>!!v)){for(const provider of ['microsoft','google']){const prefix=provider==='microsoft'?'COMPANY_MICROSOFT':'GOOGLE_LOGIN';if(process.env[prefix+'_CLIENT_ID']&&process.env[prefix+'_CLIENT_SECRET'])companyLogins.set(origin+':'+provider,companyLogin({provider,origin,clientId:process.env[prefix+'_CLIENT_ID'],clientSecret:process.env[prefix+'_CLIENT_SECRET'],sessionSecret:process.env.JWT_SECRET},{store:companyLoginStore(platformDatabase()),setSession:setServerSession}));}}
app.get('/_api/auth/company-providers',c=>c.json({microsoft:companyLogins.has(new URL(c.req.url).origin+':microsoft'),google:companyLogins.has(new URL(c.req.url).origin+':google')}));
for(const provider of ['microsoft','google'])for(const action of ['authorize','callback'] as const)app.get('/_api/auth/company_'+provider+'_'+action,c=>{const login=companyLogins.get(new URL(c.req.url).origin+':'+provider);return login?login[action](c.req.raw):c.json({error:'This sign-in provider has not been configured.'},503);});
const scheduler=schedulerHandler(platformDatabase(),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/dock/*',c=>scheduler(c.req.raw));
const objects=productionObjects();
const images=gatewayImages(platformDatabase(),objects);
for(const path of ['image','image_upload','image_bytes','image_complete'])app.all('/_api/gateway/'+path,c=>images(c.req.raw));
const mapping=mappingHandler(mappingStore(platformDatabase(),objects),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/mapping/*',c=>mapping(c.req.raw));
const layouts=layoutsHandler(layoutsStore(platformDatabase()),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/layouts/*',c=>layouts(c.req.raw));
const customers=customersHandler(customersStore(platformDatabase()),async request=>(await companySession(request)).user.id);
const jobParts=jobPartsHandler(jobPartsStore(platformDatabase()),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/job-parts',c=>jobParts(c.req.raw));
const parts=partsHandler(partsStore(platformDatabase()),async request=>(await companySession(request)).user.id);
app.all('/_api/parts',c=>parts(c.req.raw));app.all('/_api/parts/*',c=>parts(c.req.raw));
const units=unitsHandler(unitsStore(platformDatabase()),async request=>(await companySession(request)).user.id);
app.all('/_api/units',c=>units(c.req.raw));app.all('/_api/units/*',c=>units(c.req.raw));
app.all('/_api/customers',c=>customers(c.req.raw));app.all('/_api/customers/*',c=>customers(c.req.raw));
const integration=integrationApiHandler(integrationApiStore(platformDatabase()));
app.all('/api/v1/*',c=>integration(c.req.raw));
const importUpdates=importUpdatesHandler(importUpdatesStore(platformDatabase()),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/import-updates',c=>importUpdates(c.req.raw));
app.all('/_api/import-updates/*',c=>importUpdates(c.req.raw));
const repairOrders=repairOrdersHandler(repairOrdersStore(platformDatabase()),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/repair-orders',c=>repairOrders(c.req.raw));
app.all('/_api/repair-orders/*',c=>repairOrders(c.req.raw));
app.get('/_api/dock_builder/asset',c=>stagingDockAsset(c.req.raw));
const quotes=dockQuotesHandler(dockQuoteStore(platformDatabase()),async request=>(await nativeGatewayAccess(request)).authUserId);
app.all('/_api/dock-quotes',c=>quotes(c.req.raw));
const library=dockLibrary(platformDatabase(),async r=>(await nativeGatewayAccess(r)).authUserId);
app.all('/_api/dock-library',c=>library(c.req.raw));app.all('/_api/dock-library/*',c=>library(c.req.raw));
const companyAdmin=companyAdminHandler(companyAdminStore(platformDatabase()),async request=>(await companySession(request)).user.id);
app.all('/_api/company-admin/*',c=>companyAdmin(c.req.raw));
app.get('/_api/platform/current-company',async c=>{await companySession(c.req.raw);const [company]=await platformDatabase()`select id,name,logo_version,(logo is not null) as has_logo from platform_companies where id=${currentCompanyId()}`;return c.json({companyId:company.id,company});});
const platform=platformHandler(platformStore(platformDatabase()),async request=>(await companySession(request)).user.id);
app.all('/_api/platform',c=>platform(c.req.raw));app.all('/_api/platform/*',c=>platform(c.req.raw));
app.get('/_api/auth/session',async c=>(await import('../endpoints/auth/session_GET.ts')).handle(c.req.raw));
// Deliberate allowlist: unlisted integrations, webhooks, cron and legacy dispatch cannot run here.
app.post('/_api/jobs/save',c=>saveStagingJob(c.req.raw));
const routes:{method:'get'|'post';path:string;module:string}[]=[
 {method:'post',path:'/auth/logout',module:'auth/logout_POST'},
 {method:'get',path:'/gateway/links',module:'gateway/links_GET'},
 {method:'post',path:'/gateway/links',module:'gateway/links_POST'},
 {method:'get',path:'/gateway/members',module:'gateway/members_GET'},
 {method:'post',path:'/gateway/members',module:'gateway/members_POST'},
 {method:'get',path:'/access/session',module:'access/session_GET'},
 {method:'get',path:'/jobs',module:'jobs_GET'},

 {method:'post',path:'/jobs/workflow',module:'jobs/workflow_POST'},
 {method:'post',path:'/jobs/complete',module:'jobs/complete_POST'},
 {method:'get',path:'/assignments/list',module:'assignments/list_GET'},
 {method:'post',path:'/assignments/save',module:'assignments/save_POST'},
 {method:'get',path:'/dashboard/preferences',module:'dashboard/preferences_GET'},
 {method:'post',path:'/dashboard/preferences',module:'dashboard/preferences_POST'},
 {method:'get',path:'/calendar/status',module:'calendar/status_GET'},
 {method:'get',path:'/imports/status',module:'imports/status_GET'},
 {method:'get',path:'/imports/job',module:'imports/job_GET'}
];
for(const route of routes)app[route.method]('/_api'+route.path,async c=>(await import('../endpoints/'+route.module+'.ts')).handle(c.req.raw));
app.all('/_api/*',c=>c.json({error:'This integration is unavailable during migration.'},403));
app.all('/__dev/*',c=>c.notFound());app.all('/static/*',c=>c.notFound());
app.use('*',serveStatic({root:'./dist'}));app.get('*',serveStatic({path:'./dist/index.html'}));
app.onError((error,c)=>{console.error('Request failed:',error.name);return c.json({error:'Request failed.'},500);});
// Cloud Run terminates TLS before Node. Use the configured public origin for CSRF checks,
// forwarded hosts can only select the exact deployment-owned verification origin.
// Every other value falls back to the configured canonical origin; proto is ignored.
const server=serve({fetch:async request=>{
 const url=new URL(request.url);
 let origin=productionRequestOrigin(request);
 const incoming=request.headers.get('x-forwarded-host')||url.host;
 if(incoming.endsWith('.marineopstech.net')&&incoming!=='www.marineopstech.net'){try{const company=await companyForHost(platformDatabase(),'https://'+incoming);if(!company)return new Response('Unknown company address',{status:404});origin='https://'+incoming;}catch{return new Response('Unknown company address',{status:404});}}
 if(origin)request=new Request(new URL(url.pathname+url.search,origin),request);
 const company=origin===process.env.PUBLIC_ORIGIN?{id:lakeviewCompany}:await companyForHost(platformDatabase(),origin);
 return withCompany(company?.id||null,()=>app.fetch(request));
},hostname:'0.0.0.0',port:Number(process.env.PORT||8080)});
process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
