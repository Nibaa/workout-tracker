import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QUEUE_V1, progress, advanceCursor, canRecommendWork, countRollingWorkingSets } from '../src/lib/queue/policy.ts';
const base={slot:QUEUE_V1[0],baselineWeight:25,availableWeights:[24,25,26,40]};
const set=(reps=8,weight=25)=>({weight,reps,rir:2,techniqueConfirmed:true});
test('both sets must qualify',()=>{
 assert.equal(progress({...base,sets:[set(),set(7)]}).weight,25);
 assert.equal(progress({...base,sets:[set()]}).reason,'incomplete');
 assert.equal(progress({...base,sets:[set(),set()]}).weight,26);
});
test('unknown reserve or technique holds',()=>{
 assert.equal(progress({...base,sets:[set(),{weight:25,reps:8}]}).reason,'unconfirmed');
 assert.equal(progress({...base,sets:[set(),{...set(),rir:1}]}).reason,'unconfirmed');
});
test('temporary load, interrupted bout and max weight',()=>{
 assert.equal(progress({...base,sets:[set(),set()],temporaryOverride:true}).reason,'temporary');
 assert.equal(progress({...base,sets:[set(),set()],acrossSessions:true}).reason,'split-bout');
 assert.equal(progress({...base,baselineWeight:40,sets:[set(8,40),set(8,40)]}).reason,'max-weight');
});
test('accessory lower bound and warmups',()=>{
 const r=progress({...base,slot:QUEUE_V1[2],sets:[{...set(),warmup:true},set(12),set(12)]});
 assert.equal(r.targetReps,10); assert.equal(r.weight,26);
});
test('queue wrap and partial exercise',()=>{
 assert.equal(advanceCursor(9,1),9); assert.equal(advanceCursor(9,2),0);
});
test('all ceilings and continuation of third exercise',()=>{
 const u={exercisesStarted:0,workingSets:0,activeMinutes:0,rollingWorkingSets:0};
 assert.equal(canRecommendWork(u,true).allowed,true);
 assert.equal(canRecommendWork({...u,exercisesStarted:3},true).reason,'session-exercises');
 assert.equal(canRecommendWork({...u,exercisesStarted:3},false).allowed,true);
 assert.equal(canRecommendWork({...u,workingSets:6},false).reason,'session-sets');
 assert.equal(canRecommendWork({...u,activeMinutes:20},false).reason,'session-time');
 assert.equal(canRecommendWork({...u,rollingWorkingSets:24},false).reason,'rolling-sets');
});
test('rolling window excludes warmup, future and exact boundary',()=>{
 const entries=[{completedAt:'2026-12-10T12:00:00Z',warmup:false},{completedAt:'2026-12-11T12:00:00Z',warmup:false},{completedAt:'2026-12-17T11:00:00Z',warmup:true},{completedAt:'2026-12-18T12:00:00Z',warmup:false}];
 assert.equal(countRollingWorkingSets(entries,'2026-12-17T12:00:00Z'),1);
});
