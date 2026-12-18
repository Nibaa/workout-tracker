<script lang="ts">
 import { QUEUE_V1 } from '$lib/queue/policy';
 import { createQueue, apply, status, type Command } from '$lib/queue/session';
 function demoState() {
  const s=createQueue(Object.fromEntries(QUEUE_V1.map(x=>[x.exercise,{baselineWeight:10,availableWeights:[10,11,12,15,20,25,30,40]}])));
  s.active=true;return s;
 }
 let state=$state(demoState());
 let now=$state(new Date().toISOString());
 let view=$derived(status(state,now));
 let reps=$state(6);
 let rir=$state('');
 let technique=$state(false);
 let error=$state('');
 let message=$state('');
 const reasons:Record<string,string>={increase:'Both sets met the progression criteria.',incomplete:'Both sets are needed.',temporary:'Temporary load; baseline unchanged.','split-bout':'Sets were completed in separate sessions.','below-ceiling':'Rep target was not reached on both sets.',unconfirmed:'Reserve or technique was not confirmed.','different-load':'Actual load differed from the baseline.','max-weight':'No higher configured weight is available.'};
 function command(c:Command){
  try {now=new Date().toISOString();state=apply($state.snapshot(state),c,state.revision,now);error='';return true;}
  catch(e){error=e instanceof Error?e.message:'Unexpected error';return false;}
 }
 function start(){if(command({kind:'start',sessionId:crypto.randomUUID()}))message='Demo session started';}
 function finish(){if(view.session&&command({kind:'finish',sessionId:view.session.id}))message='Demo session finished. Your place is preserved.';}
 function log(){
  now=new Date().toISOString();
  const next=view.next,session=view.session;
  if(!next||!session)return;
  if(command({kind:'log',sessionId:session.id,boutId:next.boutId??crypto.randomUUID(),slotIndex:next.slotIndex,setId:crypto.randomUUID(),actual:{weight:next.weight,reps,rir:rir===''?undefined:Number(rir),techniqueConfirmed:technique}})){
   message='Demo set recorded.';technique=false;rir='';reps=view.next?.slot.minReps??6;
  }
 }
</script>
<svelte:head><title>Workout queue demo</title></svelte:head>
<main class="mx-auto max-w-md p-4 space-y-5">
 <header><h1 class="text-xl font-semibold">Workout queue</h1><p class="text-sm">Synthetic demonstration only. No real records are saved; refreshing resets the demo.</p></header>
 {#if view.next}
 <section class="rounded-xl border p-4 space-y-3">
  <p class="text-sm">Next exercise</p>
  <h2 class="text-2xl font-semibold">{view.next.slot.exercise}</h2>
  <p>{view.next.weight} kg (demo load) · {view.next.slot.minReps}–{view.next.slot.maxReps} reps · {view.next.remaining} sets remaining</p>
  <p class="text-sm">Aim for 2–3 reps in reserve.</p>
  {#if view.session}
   <form class="space-y-3" onsubmit={(e)=>{e.preventDefault();log();}}>
    <label class="block">Completed reps <input class="block w-full rounded border p-2" type="number" min="0" max="100" step="1" required bind:value={reps}/></label>
    <label class="block">Reps in reserve <select class="block w-full rounded border p-2" bind:value={rir}><option value="">Not recorded</option>{#each [0,1,2,3,4,5] as n}<option value={String(n)}>{n}</option>{/each}</select></label>
    <label class="flex gap-2"><input type="checkbox" bind:checked={technique}/> Controlled technique</label>
    <button class="w-full rounded-lg border p-3" type="submit">Record demo set</button>
   </form>
  {:else}
   <button class="w-full rounded-lg border p-3" onclick={start}>Start demo session</button>
  {/if}
 </section>
 {:else}<p>No further exercise recommended: {view.stopReason}</p>{/if}
 {#if view.session}<button class="w-full rounded-lg border p-3" onclick={finish}>Finish session</button>{/if}
 {#if view.lastCompleted?.progression}
 <section class="rounded-xl border border-dark-border bg-dark-card p-4">
  <h2 class="font-semibold">{view.lastCompleted.slot.exercise} completed</h2>
  <p>{view.lastCompleted.progression.reason==='increase'?'New baseline':'Baseline held'}: {view.lastCompleted.progression.weight} kg</p>
  <p class="text-sm text-text-secondary">{reasons[view.lastCompleted.progression.reason]}</p>
 </section>
 {/if}
 <p role="status">{message}</p>
 {#if error}<p role="alert">{error}</p>{/if}
 <button class="text-sm underline" onclick={()=>{state=demoState();now=new Date().toISOString();message='';error='';reps=6;rir='';technique=false;}}>Reset synthetic demo</button>
</main>
