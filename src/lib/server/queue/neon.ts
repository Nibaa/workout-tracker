import { Pool } from '@neondatabase/serverless';
import { initializePreview } from './preview.ts';
import { QueueRepository, type QueryClient, type Transaction } from './repository.ts';

let pool: Pool | undefined;

/** Preview/development only. Do not initialize a connection at build time. */
function getTransaction(): Transaction {
 if (process.env.VERCEL_ENV !== 'preview' || process.env.WORKOUT_QUEUE_TEST_ENABLED !== 'true') {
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
   await db.query('SET LOCAL search_path TO workout_queue_preview, pg_catalog');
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
export async function seedPreview(owner:string){ await getTransaction()(db=>initializePreview(db,owner)); }
