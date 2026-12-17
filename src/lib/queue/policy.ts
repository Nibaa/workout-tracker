/** Pure queue policy. No browser, database, clock or network dependencies. */
export interface QueueSlot {
  id: string;
  exercise: string;
  minReps: number;
  maxReps: number;
}
export const QUEUE_V1: readonly QueueSlot[] = [
  {id:'press-1',exercise:'Incline Press',minReps:6,maxReps:8},
  {id:'row-1',exercise:'Chest-Supported Row',minReps:6,maxReps:8},
  {id:'raise',exercise:'Lateral Raise',minReps:10,maxReps:12},
  {id:'squat',exercise:'Heel-Elevated Dumbbell Squat',minReps:6,maxReps:8},
  {id:'curl',exercise:'Incline Curl',minReps:6,maxReps:8},
  {id:'ohp',exercise:'Seated Overhead Press',minReps:6,maxReps:8},
  {id:'rdl',exercise:'Romanian Deadlift',minReps:6,maxReps:8},
  {id:'press-2',exercise:'Incline Press',minReps:6,maxReps:8},
  {id:'row-2',exercise:'Chest-Supported Row',minReps:6,maxReps:8},
  {id:'triceps',exercise:'Overhead Tricep Extension',minReps:8,maxReps:10}
];
export const LIMITS = Object.freeze({setsPerExercise:2, exercisesPerSession:3, setsPerSession:6, minutesPerSession:20, setsPerSevenDays:24});
export interface ActualSet {
  weight: number;
  reps: number;
  rir?: number;
  techniqueConfirmed?: boolean;
  warmup?: boolean;
}
export interface ProgressionInput {
  slot: QueueSlot;
  baselineWeight: number;
  availableWeights: readonly number[];
  sets: readonly ActualSet[];
  temporaryOverride?: boolean;
  acrossSessions?: boolean;
}
export type ProgressionReason = 'increase'|'incomplete'|'temporary'|'split-bout'|'below-ceiling'|'unconfirmed'|'different-load'|'max-weight';
export function progress(input: ProgressionInput): {weight:number; targetReps:number; reason:ProgressionReason} {
  const {slot,baselineWeight,availableWeights}=input;
  if (!Number.isFinite(baselineWeight)||baselineWeight<=0||!availableWeights.includes(baselineWeight)||
      availableWeights.some(w=>!Number.isFinite(w)||w<=0)||!Number.isInteger(slot.minReps)||
      !Number.isInteger(slot.maxReps)||slot.minReps<1||slot.maxReps<slot.minReps) throw new Error('Invalid progression configuration');
  const sets=input.sets.filter(s=>!s.warmup);
  const hold=(reason:ProgressionReason)=>({weight:baselineWeight,targetReps:slot.minReps,reason});
  if(input.temporaryOverride) return hold('temporary');
  if(input.acrossSessions) return hold('split-bout');
  if(sets.length!==LIMITS.setsPerExercise) return hold('incomplete');
  if(sets.some(s=>s.weight!==baselineWeight)) return hold('different-load');
  if(sets.some(s=>!Number.isInteger(s.reps)||s.reps<slot.maxReps)) return hold('below-ceiling');
  if(sets.some(s=>s.techniqueConfirmed!==true||s.rir===undefined||!Number.isFinite(s.rir)||s.rir<2)) return hold('unconfirmed');
  const next=availableWeights.filter(w=>w>baselineWeight).sort((a,b)=>a-b)[0];
  return next===undefined?hold('max-weight'):{weight:next,targetReps:slot.minReps,reason:'increase'};
}
export function advanceCursor(cursor:number, completedWorkingSets:number, slotCount=QUEUE_V1.length):number {
  if(!Number.isInteger(slotCount)||slotCount<1||!Number.isInteger(cursor)||cursor<0||cursor>=slotCount||
     !Number.isInteger(completedWorkingSets)||completedWorkingSets<0) throw new Error('Invalid queue position');
  return completedWorkingSets>=LIMITS.setsPerExercise?(cursor+1)%slotCount:cursor;
}
export interface SessionUsage {
  exercisesStarted:number;
  workingSets:number;
  activeMinutes:number;
  rollingWorkingSets:number;
}
export type StopReason='session-exercises'|'session-sets'|'session-time'|'rolling-sets';
/** Recommendation gate only: actual completed work must remain loggable. */
export function canRecommendWork(usage:SessionUsage, startingExercise:boolean):{allowed:boolean;reason?:StopReason} {
  if(Object.values(usage).some(v=>!Number.isFinite(v)||v<0)) throw new Error('Invalid usage');
  if(startingExercise&&usage.exercisesStarted>=LIMITS.exercisesPerSession) return {allowed:false,reason:'session-exercises'};
  if(usage.workingSets>=LIMITS.setsPerSession) return {allowed:false,reason:'session-sets'};
  if(usage.activeMinutes>=LIMITS.minutesPerSession) return {allowed:false,reason:'session-time'};
  if(usage.rollingWorkingSets>=LIMITS.setsPerSevenDays) return {allowed:false,reason:'rolling-sets'};
  return {allowed:true};
}
export function countRollingWorkingSets(sets:readonly {completedAt:string;warmup:boolean}[],now:string):number {
  const end=Date.parse(now);
  if(!Number.isFinite(end)) throw new Error('Invalid clock');
  return sets.filter(s=>{const t=Date.parse(s.completedAt);return !s.warmup&&t>end-7*86400000&&t<=end;}).length;
}
