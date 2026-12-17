BEGIN;
CREATE TABLE training_owner (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE queue_program (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES training_owner(id),
 version integer NOT NULL CHECK (version > 0),
 active boolean NOT NULL DEFAULT false,
 cursor integer NOT NULL DEFAULT 0 CHECK (cursor >= 0),
 revision bigint NOT NULL DEFAULT 0,
 UNIQUE(owner_id,id)
);
CREATE UNIQUE INDEX one_active_program ON queue_program(owner_id) WHERE active;
CREATE TABLE queue_slot (
 program_id uuid NOT NULL REFERENCES queue_program(id),
 position integer NOT NULL CHECK(position >= 0),
 exercise_key text NOT NULL,
 label text NOT NULL,
 min_reps integer NOT NULL CHECK(min_reps > 0),
 max_reps integer NOT NULL CHECK(max_reps >= min_reps),
 weight_convention text NOT NULL CHECK(weight_convention IN ('per_dumbbell','total')),
 PRIMARY KEY(program_id,position)
);
CREATE TABLE queue_load (
 program_id uuid NOT NULL REFERENCES queue_program(id),
 exercise_key text NOT NULL,
 baseline_kg numeric NOT NULL CHECK(baseline_kg > 0),
 available_kg numeric[] NOT NULL CHECK(cardinality(available_kg)>0),
 PRIMARY KEY(program_id,exercise_key),
 CHECK(baseline_kg = ANY(available_kg))
);
CREATE TABLE queue_session (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES training_owner(id),
 program_id uuid NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 FOREIGN KEY(owner_id,program_id) REFERENCES queue_program(owner_id,id),
 CHECK(finished_at IS NULL OR finished_at >= started_at)
);
CREATE UNIQUE INDEX one_open_session ON queue_session(owner_id) WHERE finished_at IS NULL;
CREATE TABLE queue_bout (
 id uuid PRIMARY KEY,
 program_id uuid NOT NULL,
 position integer NOT NULL,
 sequence bigint NOT NULL CHECK(sequence >= 0),
 planned_kg numeric NOT NULL CHECK(planned_kg > 0),
 temporary_override boolean NOT NULL DEFAULT false,
 completed_at timestamptz,
 FOREIGN KEY(program_id,position) REFERENCES queue_slot(program_id,position),
 UNIQUE(program_id,sequence),
 UNIQUE(program_id,id)
);
CREATE UNIQUE INDEX one_pending_bout ON queue_bout(program_id) WHERE completed_at IS NULL;
CREATE TABLE queue_set (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES queue_session(id),
 bout_id uuid REFERENCES queue_bout(id),
 exercise_key text NOT NULL,
 set_number integer NOT NULL CHECK(set_number > 0),
 actual_kg numeric NOT NULL CHECK(actual_kg >= 0),
 actual_reps integer NOT NULL CHECK(actual_reps >= 0),
 rir numeric CHECK(rir >= 0 AND rir <= 20),
 technique_confirmed boolean,
 warmup boolean NOT NULL DEFAULT false,
 completed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX unique_bout_working_set ON queue_set(bout_id,set_number) WHERE bout_id IS NOT NULL AND NOT warmup;
CREATE INDEX session_sets ON queue_set(session_id,completed_at);
CREATE TABLE queue_request (
 owner_id uuid NOT NULL REFERENCES training_owner(id),
 request_id uuid NOT NULL,
 payload_hash text NOT NULL,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,request_id)
);
CREATE TABLE queue_correction (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES training_owner(id),
 set_id uuid NOT NULL REFERENCES queue_set(id),
 before_value jsonb NOT NULL,
 after_value jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
