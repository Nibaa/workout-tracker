import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {serveQueue} from '../src/lib/server/queue/api.ts';
import {QueueRepository,type Transaction} from '../src/lib/server/queue/repository.ts';
import {initializePreview} from '../src/lib/server/queue/preview.ts';
import {type QueueState,status} from '../src/lib/queue/session.ts';

test('synthetic API lifecycle: start, retry, finish partial, resume, persist progression',async()=>{
 const db=new PGlite(),owner=randomUUID(),token='synthetic-test-'+'x'.repeat(32);
 let now='2026-12-18T18:00:00Z';
 const transaction:Transaction=fn=>db.transaction(async tx=>{
  await tx.query('SET LOCAL search_path TO workout_queue_preview, pg_catalog');
  return fn(tx);
 });
 try{
  await transaction(tx=>initializePreview(tx,owner));
  const options={owner,token,repository:()=>new QueueRepository(transaction),now:()=>now};
  const request=async(input?:unknown)=>{
   const response=await serveQueue(new Request('https://synthetic.example/api/queue',{
    method:input===undefined?'GET':'POST',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    ...(input===undefined?{}:{body:JSON.stringify(input)})
   }),options);
   return {code:response.status,body:await response.json()};
  };
  const get=async()=>{const r=await request();assert.equal(r.code,200);return r.body as ReturnType<typeof status>};
  const execute=async(input:unknown)=>{const r=await request(input);assert.equal(r.code,200,JSON.stringify(r.body));return r.body as ReturnType<typeof status>};
  const cmd=(expectedRevision:number,command:unknown)=>({requestId:randomUUID(),expectedRevision,command});
  const first=await get();
  assert.equal(first.revision,0);assert.equal(first.session,null);assert.equal(first.next?.remaining,2);
  const a=randomUUID(),b=randomUUID(),press=randomUUID(),row=randomUUID();
  const actual={weight:10,reps:8,rir:2,techniqueConfirmed:true};
  const start=cmd(0,{kind:'start',sessionId:a});
  assert.equal((await execute(start)).session?.id,a);
  const one=cmd(1,{kind:'log',sessionId:a,boutId:press,slotIndex:0,setId:randomUUID(),actual});
  const logged=await execute(one);
  assert.equal(logged.next?.remaining,1);
  assert.deepEqual(await execute(one),logged);
  const stale=await request(cmd(1,{kind:'finish',sessionId:a}));
  assert.equal(stale.code,409);assert.equal(stale.body.error,'STALE_REVISION');
  assert.equal((await get()).revision,2);
  const finished=await execute(cmd(2,{kind:'finish',sessionId:a}));
  assert.equal(finished.session,null);assert.equal(finished.next?.boutId,press);
  now='2026-12-19T18:00:00Z';
  assert.equal((await execute(cmd(3,{kind:'start',sessionId:b}))).next?.remaining,1);
  const resumed=await execute(cmd(4,{kind:'log',sessionId:b,boutId:press,slotIndex:0,setId:randomUUID(),actual}));
  assert.equal(resumed.next?.slotIndex,1);
  assert.equal(resumed.lastCompleted?.progression?.reason,'split-bout');
  assert.equal(resumed.lastCompleted?.progression?.weight,10);
  const rowSet=(revision:number)=>cmd(revision,{kind:'log',sessionId:b,boutId:row,slotIndex:1,setId:randomUUID(),actual});
  assert.equal((await execute(rowSet(5))).next?.remaining,1);
  const advanced=await execute(rowSet(6));
  assert.equal(advanced.next?.slotIndex,2);
  assert.equal(advanced.lastCompleted?.progression?.reason,'increase');
  assert.equal(advanced.lastCompleted?.progression?.weight,11);
  const done=await execute(cmd(7,{kind:'finish',sessionId:b}));
  assert.equal(done.session,null);
  await transaction(tx=>initializePreview(tx,owner)); // repeat seed must not reset history
  assert.deepEqual(await get(),done);
  const persisted=await db.query<{state:QueueState}>('SELECT state FROM workout_queue_preview.workout_queue_state WHERE owner_id=$1',[owner]);
  assert.equal(persisted.rows[0].state.loads['Incline Press'].baselineWeight,10);
  assert.equal(persisted.rows[0].state.loads['Chest-Supported Row'].baselineWeight,11);
  assert.equal(persisted.rows[0].state.completed.length,2);
  assert.equal(persisted.rows[0].state.sessions.length,2);
  assert.equal((await db.query("SELECT to_regclass('public.workout_queue_state') AS t")).rows[0].t,null);
 }finally{await db.close();}
});
