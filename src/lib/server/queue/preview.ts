import { createQueue } from '../../queue/session.ts';
import { QUEUE_V1 } from '../../queue/policy.ts';
import type { QueryClient } from './repository.ts';
/** Dedicated synthetic namespace; never access the production/default schema. */
export async function initializePreview(db:QueryClient,owner:string){
 await db.query('CREATE SCHEMA IF NOT EXISTS workout_queue_preview');
 await db.query(`CREATE TABLE IF NOT EXISTS workout_queue_preview.workout_queue_state (owner_id uuid PRIMARY KEY,schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version=1),state jsonb NOT NULL CHECK(jsonb_typeof(state)=\'object\'),updated_at timestamptz NOT NULL DEFAULT now())`);
 await db.query(`CREATE TABLE IF NOT EXISTS workout_queue_preview.workout_queue_request (owner_id uuid NOT NULL REFERENCES workout_queue_preview.workout_queue_state(owner_id),request_id uuid NOT NULL,payload_hash text NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,request_id))`);
 const state=createQueue(Object.fromEntries(QUEUE_V1.map(s=>[s.exercise,{baselineWeight:10,availableWeights:[10,11,12]}])));state.active=true;
 await db.query('INSERT INTO workout_queue_preview.workout_queue_state(owner_id,state) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO NOTHING',[owner,JSON.stringify(state)]);
}
