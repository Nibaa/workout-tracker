import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {QueueRepository,parseRequest,type Transaction} from '../src/lib/server/queue/repository.ts';
import {createQueue} from '../src/lib/queue/session.ts';

test('SQL migration, durable workout state, owner isolation, retries and conflict rollback', async () => {
 const db=new PGlite();
 try {
  await db.exec(await readFile(new URL('../db/migrations/001_queue.sql',import.meta.url),'utf8'));
  const owner=randomUUID(), other=randomUUID(), sessionId=randomUUID(), boutId=randomUUID(), now='2026-12-18T18:00:00Z';
  const state=createQueue({'Incline Press':{baselineWeight:25,availableWeights:[25,26]},'Chest-Supported Row':{baselineWeight:25,availableWeights:[25,26]}});
  state.active=true;
  await db.query('INSERT INTO workout_queue_state(owner_id,state) VALUES ($1,$2::jsonb)',[owner,JSON.stringify(state)]);
  const transaction:Transaction=fn=>db.transaction(tx=>fn(tx));
  const repo=new QueueRepository(transaction);
  const start={requestId:randomUUID(),expectedRevision:0,command:{kind:'start',sessionId}};
  const first=await repo.execute(owner,start,now);
  assert.equal(first.session?.id, sessionId);
  assert.deepEqual(await repo.execute(owner,start,now),first);
  await assert.rejects(repo.execute(owner,{...start,command:{kind:'start',sessionId:randomUUID()}},now),/REQUEST_CONFLICT/);
  const log=(revision:number)=>({requestId:randomUUID(),expectedRevision:revision,command:{kind:'log',sessionId,boutId,slotIndex:0,setId:randomUUID(),actual:{weight:25,reps:8,rir:2,techniqueConfirmed:true}}});
  const one=log(1);
  assert.equal((await repo.execute(owner,one,now)).next?.remaining,1);
  assert.equal((await repo.execute(owner,one,now)).next?.remaining,1);
  await assert.rejects(repo.execute(owner,log(1),now),/STALE_REVISION/);
  assert.equal((await repo.read(owner,now)).revision,2);
  assert.equal((await repo.execute(owner,log(2),now)).next?.slotIndex,1);
  const restarted=new QueueRepository(transaction);
  assert.equal((await restarted.read(owner,now)).next?.slotIndex,1);
  await assert.rejects(restarted.read(other,now),/NOT_CONFIGURED/);
  const stored=await db.query<{state:typeof state}>('SELECT state FROM workout_queue_state WHERE owner_id=$1',[owner]);
  assert.equal(stored.rows[0].state.loads['Incline Press'].baselineWeight,26);
  assert.equal(stored.rows[0].state.completed[0].sets.length,2);
 }finally{await db.close();}
});
test('runtime validation does not infer RIR or accept malformed identifiers',()=>{
 const r={requestId:randomUUID(),expectedRevision:0,command:{kind:'log',sessionId:randomUUID(),boutId:randomUUID(),setId:randomUUID(),slotIndex:0,actual:{weight:25,reps:8}}};
 const p=parseRequest(r);
 assert.equal(p.command.kind==='log'&&p.command.actual.rir,undefined);
 assert.throws(()=>parseRequest({...r,requestId:'malformed'}),/INVALID_ID/);
 assert.throws(()=>parseRequest({...r,command:{...r.command,actual:{weight:'25',reps:8}}}),/INVALID_NUMBER/);
});
