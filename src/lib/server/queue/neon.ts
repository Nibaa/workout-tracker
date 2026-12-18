import { Pool } from '@neondatabase/serverless';
import { initializeLive } from './live.ts';
import { initializePreview } from './preview.ts';
import { QueueRepository, type QueryClient, type Transaction } from './repository.ts';

let pool: Pool | undefined;

/** Strictly separated preview/live namespaces. No connection at build time. */
function getTransaction(): Transaction {
 const preview=process.env.VERCEL_ENV==='preview'&&process.env.WORKOUT_QUEUE_TEST_ENABLED==='true';
 const live=process.env.VERCEL_ENV==='production'&&process.env.WORKOUT_QUEUE_ENABLED==='true';
 if (!preview&&!live) {
  throw Error('QUEUE_BACKEND_DISABLED');
 }
 const url = process.env.DATABASE_URL;
 if (!url) throw Error('QUEUE_DATABASE_NOT_CONFIGURED');
 pool ??= new Pool({connectionString:url,max:2});
 const currentPool = pool;
 const transaction: Transaction = async fn => {
  const client = await currentPool.connect();
  try {
   await client.query('BEGIN');
   const db: QueryClient = {query: async <T>(sql:string, values?:unknown[]) => {
    const result = await client.query(sql,values);
    return {rows:result.rows as T[]};
   }};
   await db.query(preview?'SET LOCAL search_path TO workout_queue_preview, pg_catalog':'SET LOCAL search_path TO workout_queue_live, pg_catalog');
   const result = await fn(db);
   await client.query('COMMIT');
   return result;
  } catch (error) {
   try { await client.query('ROLLBACK'); } catch { /* preserve original failure */ }
   throw error;
  } finally {
   client.release();
  }
 };
 return transaction;
}

export function getQueueRepository(): QueueRepository { return new QueueRepository(getTransaction()); }
export async function seedPreview(owner:string){ if(process.env.VERCEL_ENV!=='preview')throw Error('QUEUE_BACKEND_DISABLED');await getTransaction()(db=>initializePreview(db,owner)); }
export async function seedLive(owner:string){if(process.env.VERCEL_ENV!=='production')throw Error('QUEUE_BACKEND_DISABLED');await getTransaction()(db=>initializeLive(db,owner));}

