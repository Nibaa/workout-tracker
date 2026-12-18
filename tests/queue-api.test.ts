import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {serveQueue,authenticate} from '../src/lib/server/queue/api.ts';
import type {QueueRepository} from '../src/lib/server/queue/repository.ts';
const token='a'.repeat(48),owner=randomUUID();
test('authentication denies malformed, missing and wrong credentials before database access',async()=>{
 let calls=0;const repository=()=>{calls++;throw Error('should not open');};
 for(const auth of [undefined,'Bearer wrong','Basic '+token]){
  const r=await serveQueue(new Request('https://example.test',{headers:auth?{authorization:auth}:{}}),{token,owner,repository});
  assert.equal(r.status,401);
 }
 assert.equal(calls,0);assert.equal(authenticate('Bearer '+token,token,owner),owner);assert.equal(authenticate('Bearer short','short',owner),null);
});
test('authenticated API uses trusted owner, server clock, and maps errors without exposing database secrets',async()=>{
 const calls:unknown[][]=[];const repository=()=>({read:async(...a:unknown[])=>{calls.push(a);return {active:false};},execute:async(...a:unknown[])=>{calls.push(a);throw Error('STALE_REVISION');}} as unknown as QueueRepository);
 const headers={authorization:'Bearer '+token,'content-type':'application/json'},now=()=> '2026-12-18T18:00:00Z';
 const opts={token,owner,repository,now};
 const r=await serveQueue(new Request('https://example.test',{headers}),opts);
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(calls[0],[owner,now()]);
 const input={owner:'attacker',timestamp:'anything'};
 const p=await serveQueue(new Request('https://example.test',{method:'POST',headers,body:JSON.stringify(input)}),opts);
 assert.equal(p.status,409);assert.deepEqual(calls[1],[owner,input,now()]);
 const secret=await serveQueue(new Request('https://example.test',{headers}),{...opts,repository:()=>{throw Error('postgres://secret');}});
 assert.deepEqual(await secret.json(),{error:'BACKEND_UNAVAILABLE'});
});

test('preview seed is isolated and repeatable',async()=>{
 const {PGlite}=await import('@electric-sql/pglite'); const {initializePreview}=await import('../src/lib/server/queue/preview.ts');
 const db=new PGlite();try{
  await db.transaction(tx=>initializePreview(tx,owner));
  await db.query("UPDATE workout_queue_preview.workout_queue_state SET state=jsonb_set(state,'{revision}','42')");
  await db.transaction(tx=>initializePreview(tx,owner));
  const r=await db.query<{revision:number}>("SELECT (state->>'revision')::int AS revision FROM workout_queue_preview.workout_queue_state");
  assert.equal(r.rows[0].revision,42);
  assert.equal((await db.query("SELECT to_regclass('public.workout_queue_state') AS t")).rows[0].t,null);
 }finally{await db.close();}
});

test('live initialization is inactive, empty and isolated from preview',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');const {initializeLive}=await import('../src/lib/server/queue/live.ts');
 const {initializePreview}=await import('../src/lib/server/queue/preview.ts');
 const db=new PGlite();try{
  await db.transaction(tx=>initializePreview(tx,owner));
  await db.transaction(tx=>initializeLive(tx,owner));
  const live=(await db.query<{state:{active:boolean;loads:object;completed:unknown[]}}>('SELECT state FROM workout_queue_live.workout_queue_state')).rows[0].state;
  assert.equal(live.active,false);assert.deepEqual(live.loads,{});assert.deepEqual(live.completed,[]);
  assert.equal((await db.query<{a:boolean}>("SELECT (state->>'active')::boolean AS a FROM workout_queue_preview.workout_queue_state")).rows[0].a,true);
 }finally{await db.close();}
});
