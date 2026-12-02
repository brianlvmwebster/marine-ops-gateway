import {readFile} from 'node:fs/promises';
import {platformDatabase} from '../platform/database';
const environment=process.env.APP_ENV;
if(!['staging','production'].includes(environment||'')||process.env.GOOGLE_CLOUD_PROJECT!=='marine-ops'||new URL(process.env.DATABASE_URL||'').pathname!=='/marine_ops_'+environment||process.env.FLOOT_DATABASE_URL)throw Error('Explicit standalone database required.');
const db=platformDatabase(),connection=await db.reserve();
try{await connection.unsafe(await readFile(new URL('../migrations/030-company-admin.sql',import.meta.url),'utf8'));
await connection.unsafe(await readFile(new URL('../migrations/031-company-subdomains.sql',import.meta.url),'utf8'));
if(environment==='production')await connection.unsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON platform_login_policy,platform_identities,platform_login_transfers TO marine_ops_production_app');
console.log('Company administration initialized. Existing identities and access retained. Demo has no seeded users.');
}finally{connection.release();await db.end();}
