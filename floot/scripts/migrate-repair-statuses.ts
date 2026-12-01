import {readFile} from 'node:fs/promises';
import {platformDatabase} from '../platform/database';

// Operator-run only. Never connect to Floot or run migrations on web startup.
const environment=process.env.APP_ENV;
if(!['staging','production'].includes(environment||'')||process.env.GOOGLE_CLOUD_PROJECT!=='marine-ops'
 ||new URL(process.env.DATABASE_URL||'').pathname!=='/marine_ops_'+environment||process.env.FLOOT_DATABASE_URL)
 throw Error('Explicit standalone staging or production database required.');
const db=platformDatabase(),connection=await db.reserve();
try{
 await connection.unsafe(await readFile(new URL('../migrations/029-repair-order-statuses.sql',import.meta.url),'utf8'));
 console.log('Repair order statuses migrated; review metadata and source notes preserved.');
}finally{connection.release();await db.end();}
