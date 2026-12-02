import postgres from 'postgres';
import {databaseCompany} from './company-context';
const clients=new Map<string,ReturnType<typeof postgres>>();
export function companyDatabase(){
 const company=databaseCompany();
 let client=clients.get(company);if(client)return client;
 const url=process.env.DATABASE_URL||process.env.FLOOT_DATABASE_URL;if(!url)throw Error('Database configuration is missing.');
 client=postgres(url,{max:3,idle_timeout:10,prepare:false,connection:{'marine_ops.company_id':company},...(process.env.CLOUD_SQL_CONNECTION_NAME?{host:'/cloudsql/'+process.env.CLOUD_SQL_CONNECTION_NAME}:{})});
 clients.set(company,client);return client;
}
// Stores are constructed once, but resolve their pool at each request. Each pool has
// an immutable startup company setting: concurrent requests never SET shared state.
const dynamic=new Proxy(function(){},{apply(_target,_this,args){return Reflect.apply(companyDatabase(),undefined,args);},get(_target,key){const client=companyDatabase() as any;const value=client[key];return typeof value==='function'?value.bind(client):value;}}) as unknown as ReturnType<typeof postgres>;
export function platformDatabase(){return dynamic;}
