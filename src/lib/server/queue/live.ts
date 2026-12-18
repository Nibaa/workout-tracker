import { createQueue } from '../../queue/session.ts';
import type { QueryClient } from './repository.ts';
/** Dedicated live namespace; never touch the original local history or preview tables. */
export async function initializeLive(db:QueryClient,owner:string){
 await db.query('CREATE SCHEMA IF NOT EXISTS workout_queue_live');
 await db.query(`CREATE TABLE IF NOT EXISTS workout_queue_live.workout_queue_state (owner_id uuid PRIMARY KEY,schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version=1),state jsonb NOT NULL CHECK(jsonb_typeof(state)=\'object\'),updated_at timestamptz NOT NULL DEFAULT now())`);
 await db.query(`CREATE TABLE IF NOT EXISTS workout_queue_live.workout_queue_request (owner_id uuid NOT NULL REFERENCES workout_queue_live.workout_queue_state(owner_id),request_id uuid NOT NULL,payload_hash text NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,request_id))`);
 const state=createQueue({});
 await db.query('INSERT INTO workout_queue_live.workout_queue_state(owner_id,state) VALUES($1,$2::jsonb) ON CONFLICT(owner_id) DO NOTHING',[owner,JSON.stringify(state)]);
}

