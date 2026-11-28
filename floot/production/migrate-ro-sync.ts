import {readFile} from 'node:fs/promises';
import {platformDatabase} from '../platform/database';

// Explicit operator-run additive migration, never run by the web server.
if (process.env.APP_ENV !== 'production'
    || process.env.GOOGLE_CLOUD_PROJECT !== 'marine-ops'
    || new URL(process.env.DATABASE_URL || '').pathname !== '/marine_ops_production'
    || process.env.FLOOT_DATABASE_URL) throw Error('Explicit standalone production database required.');
const db=platformDatabase();
const connection=await db.reserve();
try {
  await connection.unsafe(await readFile(new URL('../migrations/026-ro-sync.sql',import.meta.url),'utf8'));
  await connection.unsafe('GRANT SELECT, INSERT, UPDATE ON repair_order_sync_sources TO marine_ops_production_app');
  console.log('RO sync baseline schema ready with scoped application access; no operational records changed.');
} finally {connection.release();await db.end();}
