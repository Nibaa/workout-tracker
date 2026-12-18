import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createQueue,apply,status} from '../src/lib/queue/session.ts';
const now='2026-12-17T12:00:00Z', later='2026-12-18T12:00:00Z';
const make=()=>{const s=createQueue({'Incline Press':{baselineWeight:25,availableWeights:[25,26]},'Chest-Supported Row':{baselineWeight:25,availableWeights:[25,26]}});s.active=true;return s;};
const actual={weight:25,reps:8,rir:2,techniqueConfirmed:true};
const start=(s:ReturnType<typeof make>,id='s1',at=now)=>apply(s,{kind:'start',sessionId:id},s.revision,at);
const log=(s:ReturnType<typeof make>,id:string,sessionId='s1',at=now)=>apply(s,{kind:'log',sessionId,boutId:'b1',slotIndex:0,setId:id,actual},s.revision,at);
test('inactive queue cannot start',()=>{const s=make();s.active=false;assert.throws(()=>start(s),/INACTIVE/);});
test('start is resumable and does not create second session',()=>{const s=start(make());const r=start(s,'s2');assert.equal(r.sessions.length,1);assert.equal(r.revision,s.revision);});
test('partial set retains queue, complete advances and progresses',()=>{let s=log(start(make()),'x1');assert.equal(status(s,now).next?.remaining,1);assert.equal(s.cursor,0);s=log(s,'x2');assert.equal(s.cursor,1);assert.equal(s.loads['Incline Press'].baselineWeight,26);});
test('finish and resume partial bout without progression',()=>{let s=log(start(make()),'x1');s=apply(s,{kind:'finish',sessionId:'s1'},s.revision,now);s=start(s,'s2',later);s=log(s,'x2','s2',later);assert.equal(s.cursor,1);assert.equal(s.loads['Incline Press'].baselineWeight,25);});
test('stale revision and duplicate set rejected',()=>{const s=log(start(make()),'x1');assert.throws(()=>log(s,'x1'),/DUPLICATE_SET/);assert.throws(()=>apply(s,{kind:'finish',sessionId:'s1'},0,now),/STALE_REVISION/);});
test('elapsed ceiling hides recommendations but permits actual log',()=>{let s=start(make());const at='2026-12-17T12:21:00Z';assert.equal(status(s,at).stopReason,'session-time');s=log(s,'x1','s1',at);assert.equal(s.pending?.sets.length,1);});
test('unconfigured weight is not invented',()=>{const s=make();delete s.loads['Incline Press'];assert.equal(status(s,now).stopReason,'unconfigured');assert.throws(()=>start(s),/NO_RECOMMENDED_WORK/);});

test('live queue requires explicitly chosen loads and activation',()=>{
 let s=createQueue({});
 assert.equal(status(s,now).missingLoads.length,8);
 assert.throws(()=>apply(s,{kind:'activate',confirmed:true},s.revision,now),/UNCONFIGURED_LOAD/);
 assert.throws(()=>apply(s,{kind:'configure',exercise:'Incline Press',load:{baselineWeight:10,availableWeights:[11]}},s.revision,now),/INVALID_LOAD/);
 for(const exercise of status(s,now).missingLoads)s=apply(s,{kind:'configure',exercise,load:{baselineWeight:10,availableWeights:[10,12]}},s.revision,now);
 assert.equal(s.active,false);assert.equal(status(s,now).next,null);
 s=apply(s,{kind:'activate',confirmed:true},s.revision,now);
 assert.equal(status(s,now).next?.weight,10);
 assert.throws(()=>apply(s,{kind:'configure',exercise:'Incline Press',load:{baselineWeight:10,availableWeights:[10]}},s.revision,now),/PROGRAM_ALREADY_ACTIVE/);
});
