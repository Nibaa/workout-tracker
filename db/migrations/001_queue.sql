-- Initial queue MVP schema. Only for a new, empty workout database.
-- The state document is the authoritative domain aggregate, not a second cache.
BEGIN;
CREATE TABLE IF NOT EXISTS workout_queue_state (
 owner_id uuid PRIMARY KEY,
 schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version = 1),
 state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workout_queue_request (
 owner_id uuid NOT NULL REFERENCES workout_queue_state(owner_id),
 request_id uuid NOT NULL,
 payload_hash text NOT NULL,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id, request_id)
);
COMMIT;
