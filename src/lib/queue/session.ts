import { QUEUE_V1, LIMITS, advanceCursor, canRecommendWork, countRollingWorkingSets, progress, type ActualSet, type QueueSlot } from './policy.ts';
export interface Load { baselineWeight:number; availableWeights:number[] }
export interface RecordedSet extends ActualSet { id:string; sessionId:string; completedAt:string }
export interface Bout { id:string; slotIndex:number; plannedWeight:number; sets:RecordedSet[]; progression?:ReturnType<typeof progress> }
export interface Session { id:string; startedAt:string; finishedAt?:string }
export interface QueueState {
 active:boolean; revision:number; cursor:number; slots:QueueSlot[];
 loads:Record<string,Load>; sessions:Session[]; pending?:Bout;
 completed:Bout[];
}
export type Command =
 | {kind:'configure'; exercise:string; load:Load}
 | {kind:'activate'; confirmed:true}
 | {kind:'start'; sessionId:string}
 | {kind:'finish'; sessionId:string}
 | {kind:'log'; sessionId:string; boutId:string; slotIndex:number; setId:string; actual:ActualSet};
export function createQueue(loads:Record<string,Load>):QueueState {
 return {active:false,revision:0,cursor:0,slots:QUEUE_V1.map(s=>({...s})),loads:structuredClone(loads),sessions:[],completed:[]};
}
function openSession(s:QueueState){return s.sessions.find(x=>!x.finishedAt)}
function allSets(s:QueueState){return [...s.completed,...(s.pending?[s.pending]:[])].flatMap(b=>b.sets)}
export function status(s:QueueState,now:string){
 const t=Date.parse(now); if(!Number.isFinite(t))throw Error('INVALID_TIME');
 const session=openSession(s),slot=s.slots[s.cursor],load=s.loads[slot.exercise];
 const sets=allSets(s), own=sets.filter(x=>x.sessionId===session?.id);
 const bouts=[...s.completed,...(s.pending?[s.pending]:[])];
 const exercisesStarted=bouts.filter(b=>b.sets.some(x=>x.sessionId===session?.id)).length;
 const startingExercise=!s.pending?.sets.some(x=>x.sessionId===session?.id);
 const gate=canRecommendWork({exercisesStarted,workingSets:own.filter(x=>!x.warmup).length,activeMinutes:session?Math.max(0,(t-Date.parse(session.startedAt))/60000):0,rollingWorkingSets:countRollingWorkingSets(sets.map(x=>({completedAt:x.completedAt,warmup:!!x.warmup})),now)},startingExercise);
 const last=s.completed.at(-1);
 return {active:s.active,revision:s.revision,session:session??null,slots:s.slots,loads:s.loads,missingLoads:[...new Set(s.slots.map(x=>x.exercise))].filter(x=>!s.loads[x]),recentSets:bouts.flatMap(b=>b.sets.map(a=>({...a,exercise:s.slots[b.slotIndex].exercise}))).slice(-24).reverse(),weightConvention:'kg-per-dumbbell',lastCompleted:last?{boutId:last.id,slot:s.slots[last.slotIndex],progression:last.progression??null}:null,next:s.active&&load&&gate.allowed?{slot,slotIndex:s.cursor,weight:s.pending?.plannedWeight??load.baselineWeight,remaining:LIMITS.setsPerExercise-(s.pending?.sets.length??0),boutId:s.pending?.id??null}:null,stopReason:!s.active?'inactive':!load?'unconfigured':gate.reason??null};
}
/** Pure transition. Caller must authenticate, serialize writes, persist atomically and handle idempotency before calling. */
export function apply(state:QueueState, command:Command, expectedRevision:number, now:string):QueueState{
 if(expectedRevision!==state.revision)throw Error('STALE_REVISION');
 if(!Number.isFinite(Date.parse(now)))throw Error('INVALID_TIME');
 const s=structuredClone(state), session=openSession(s);
 if(command.kind==='configure'){
  if(s.active||s.sessions.length)throw Error('PROGRAM_ALREADY_ACTIVE');
  if(!s.slots.some(x=>x.exercise===command.exercise))throw Error('INVALID_EXERCISE');
  const l=command.load;
  if(!Number.isFinite(l.baselineWeight)||l.baselineWeight<5||l.baselineWeight>40||!l.availableWeights.includes(l.baselineWeight)||l.availableWeights.some(w=>!Number.isFinite(w)||w<5||w>40))throw Error('INVALID_LOAD');
  s.loads[command.exercise]={baselineWeight:l.baselineWeight,availableWeights:[...new Set(l.availableWeights)].sort((a,b)=>a-b)};
  s.revision++;return s;
 }
 if(command.kind==='activate'){
  if(command.confirmed!==true)throw Error('CONFIRMATION_REQUIRED');
  if(s.active)return s;
  if(s.slots.some(x=>!s.loads[x.exercise]))throw Error('UNCONFIGURED_LOAD');
  s.active=true;s.revision++;return s;
 }
 if(!s.active)throw Error('INACTIVE_PROGRAM');
 if(command.kind==='start'){
  if(session)return s;
  if(s.sessions.some(x=>x.id===command.sessionId))throw Error('DUPLICATE_SESSION');
  if(!status(s,now).next)throw Error('NO_RECOMMENDED_WORK');
  s.sessions.push({id:command.sessionId,startedAt:now});
 }else{
  if(!session||session.id!==command.sessionId)throw Error('NO_MATCHING_SESSION');
  if(Date.parse(now)<Date.parse(session.startedAt))throw Error('INVALID_TIME');
  if(command.kind==='finish'){session.finishedAt=now;}
  else {
   const a=command.actual;
   if(a.warmup||!Number.isFinite(a.weight)||a.weight<=0||!Number.isInteger(a.reps)||a.reps<0||
    (a.rir!==undefined&&(!Number.isFinite(a.rir)||a.rir<0||a.rir>20)))throw Error('INVALID_SET');
   if(command.slotIndex!==s.cursor)throw Error('WRONG_SLOT');
   if(allSets(s).some(x=>x.id===command.setId))throw Error('DUPLICATE_SET');
   const slot=s.slots[s.cursor],load=s.loads[slot.exercise];
   if(!load)throw Error('UNCONFIGURED_LOAD');
   if(!s.pending){
    if(s.completed.some(b=>b.id===command.boutId))throw Error('DUPLICATE_BOUT');
    s.pending={id:command.boutId,slotIndex:s.cursor,plannedWeight:load.baselineWeight,sets:[]};
   }
   const b=s.pending;
   if(b.id!==command.boutId)throw Error('WRONG_BOUT');
   b.sets.push({...a,id:command.setId,sessionId:session.id,completedAt:now});
   if(b.sets.length===LIMITS.setsPerExercise){
    const p=progress({slot,baselineWeight:load.baselineWeight,availableWeights:load.availableWeights,sets:b.sets,acrossSessions:new Set(b.sets.map(x=>x.sessionId)).size>1});
    load.baselineWeight=p.weight;
    b.progression=p;
    s.completed.push(b);delete s.pending;s.cursor=advanceCursor(s.cursor,b.sets.length,s.slots.length);
   }
  }
 }
 s.revision++;return s;
}

