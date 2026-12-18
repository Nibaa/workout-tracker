import { createHash } from 'node:crypto';
import { apply, status, type Command, type QueueState } from '../../queue/session.ts';

export interface QueryClient {
 query<T>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
}
export type Transaction = <T>(fn: (client: QueryClient) => Promise<T>) => Promise<T>;
type Result = ReturnType<typeof status>;
interface Request { requestId: string; expectedRevision: number; command: Command }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(value: unknown): string {
 if (typeof value !== 'string' || !uuid.test(value)) throw Error('INVALID_ID');
 return value.toLowerCase();
}
function object(value: unknown): Record<string, unknown> {
 if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('INVALID_REQUEST');
 return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number, integer = false): number {
 if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw Error('INVALID_NUMBER');
 return value;
}
/** Strictly rebuild the command; caller-supplied owner or timestamps are never used. */
export function parseRequest(value: unknown): Request {
 const r = object(value), c = object(r.command);
 const requestId = id(r.requestId), expectedRevision = number(r.expectedRevision, 0, Number.MAX_SAFE_INTEGER, true);
 const sessionId = id(c.sessionId);
 let command: Command;
 if (c.kind === 'start' || c.kind === 'finish') command = {kind:c.kind, sessionId};
 else if (c.kind === 'log') {
  const a = object(c.actual);
  if (a.techniqueConfirmed !== undefined && typeof a.techniqueConfirmed !== 'boolean') throw Error('INVALID_TECHNIQUE');
  command = {kind:'log', sessionId, boutId:id(c.boutId), setId:id(c.setId), slotIndex:number(c.slotIndex,0,999,true),
   actual:{weight:number(a.weight,0.01,1000), reps:number(a.reps,0,1000,true),
    ...(a.rir === undefined ? {} : {rir:number(a.rir,0,20)}),
    ...(a.techniqueConfirmed === undefined ? {} : {techniqueConfirmed:a.techniqueConfirmed as boolean})}};
 } else throw Error('INVALID_COMMAND');
 return { requestId, expectedRevision, command };
}

/** Internal service. The route MUST authenticate and pass a trusted owner UUID.
 * Transaction callback must use one connection from BEGIN through COMMIT.
 */
export class QueueRepository {
 private readonly transaction: Transaction;
 constructor(transaction: Transaction) { this.transaction = transaction; }
 async read(owner: string, now: string): Promise<Result> {
  const ownerId = id(owner);
  return this.transaction(async db => {
   const {rows} = await db.query<{state:QueueState}>('SELECT state FROM workout_queue_state WHERE owner_id=$1',[ownerId]);
   if (!rows[0]) throw Error('NOT_CONFIGURED');
   return status(rows[0].state, now);
  });
 }
 async execute(owner: string, input: unknown, now: string): Promise<Result> {
  const ownerId = id(owner), request = parseRequest(input);
  const hash = createHash('sha256').update(JSON.stringify({expectedRevision:request.expectedRevision,command:request.command})).digest('hex');
  return this.transaction(async db => {
   // Serialize all commands for this owner, including retries.
   const locked = await db.query<{state:QueueState}>('SELECT state FROM workout_queue_state WHERE owner_id=$1 FOR UPDATE',[ownerId]);
   if (!locked.rows[0]) throw Error('NOT_CONFIGURED');
   const prior = await db.query<{payload_hash:string;response:Result}>('SELECT payload_hash,response FROM workout_queue_request WHERE owner_id=$1 AND request_id=$2',[ownerId,request.requestId]);
   if (prior.rows[0]) {
    if (prior.rows[0].payload_hash !== hash) throw Error('REQUEST_CONFLICT');
    return prior.rows[0].response;
   }
   const next = apply(locked.rows[0].state,request.command,request.expectedRevision,now);
   const response = status(next,now);
   await db.query('UPDATE workout_queue_state SET state=$2::jsonb, updated_at=now() WHERE owner_id=$1',[ownerId,JSON.stringify(next)]);
   await db.query('INSERT INTO workout_queue_request(owner_id,request_id,payload_hash,response) VALUES ($1,$2,$3,$4::jsonb)',[ownerId,request.requestId,hash,JSON.stringify(response)]);
   return response;
  });
 }
}
