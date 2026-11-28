import {readFile} from 'node:fs/promises';
import {platformDatabase} from '../platform/database';
import {stagingOnly} from './config';
stagingOnly();
const db=platformDatabase();
try {
  const connection=await db.reserve();
  try {
    await connection.unsafe(await readFile(new URL('../migrations/026-ro-sync.sql',import.meta.url),'utf8'));
  } finally {connection.release();}
  console.log('Combined RO sync baseline schema ready. No operational records changed.');
} finally {await db.end();}
