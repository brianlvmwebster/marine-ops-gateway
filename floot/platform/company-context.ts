import {AsyncLocalStorage} from 'node:async_hooks';
const context=new AsyncLocalStorage<string|null>();
export const lakeviewCompany='00000000-0000-4000-8000-000000000001';
export function withCompany<T>(id:string|null,run:()=>T):T {
 if(id!==null&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error('Invalid company context');
 return context.run(id,run);
}
export function requestCompany(){return context.getStore();}
export function currentCompanyId():string {
 const id=context.getStore();
 if(id)return id;
 if(id===undefined&&process.env.APP_ENV!=='production')return lakeviewCompany;
 throw Object.assign(new Error('Open this app at your company address.'),{status:403});
}
export function databaseCompany(){const id=context.getStore();return id===undefined&&process.env.APP_ENV!=='production'?lakeviewCompany:(id||'00000000-0000-0000-0000-000000000000');}
export function schedulerSchema(){const id=currentCompanyId();return id===lakeviewCompany?'dock_scheduler_lakeview':'dock_scheduler_'+id.replaceAll('-','');}
