import {readFile} from 'node:fs/promises';
import {platformDatabase} from '../platform/database';
const environment=process.env.APP_ENV;
if(!['staging','production'].includes(environment||'')||process.env.GOOGLE_CLOUD_PROJECT!=='marine-ops'||new URL(process.env.DATABASE_URL||'').pathname!=='/marine_ops_'+environment||process.env.FLOOT_DATABASE_URL)throw Error('Explicit standalone database required.');
const db=platformDatabase(),connection=await db.reserve();
try{await connection.unsafe(await readFile(new URL('../migrations/032-company-app-isolation.sql',import.meta.url),'utf8'));
if(environment==='production'){
 await connection.unsafe('GRANT USAGE ON SCHEMA dock_scheduler_00000000000040008000000000000002 TO marine_ops_production_app');
 await connection.unsafe('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA dock_scheduler_00000000000040008000000000000002 TO marine_ops_production_app');
 await connection.unsafe('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA dock_scheduler_00000000000040008000000000000002 TO marine_ops_production_app');
}
console.log('Company app isolation initialized. Demo tools are available and disabled until enabled by an operator.');
}finally{connection.release();await db.end();}
