# Conversational workout contract (draft)

All operations use the authenticated owner's server state. Never trust an owner ID supplied by the client. Read-only status does not activate a program or start a session. No real data used in development.

| Tool | Required arguments | Behaviour |
| --- | --- | --- |
| get_training_status | none | Current revision, activation, session, next slot, weight convention, load, remaining sets, ceiling reason |
| start_workout | requestId, expectedRevision, sessionId | Create or resume, return canonical status |
| log_set | requestId, expectedRevision, sessionId, boutId, slotIndex, setId, weightKg, reps | Optional RIR and techniqueConfirmed; never infer missing values; return status and progression explanation |
| finish_workout | requestId, expectedRevision, sessionId | Close session, preserve pending exercise |
| get_exercise_history | exerciseKey, optional limit | Actuals and dates, distinguish planned values |
| get_training_summary | from, to | Aggregate logged working sets, completed exercises, no missed-target metrics |
| correct_log | requestId, expectedRevision, setId, explicit changed fields | Audited correction; recompute or flag downstream progression conflicts |
| log_extra_exercise | requestId, expectedRevision, explicit exercise/date/sets | Counts toward workload; no queue advancement |
| update_program | requestId, expectedRevision, approved proposal version | Explicit owner approval required |

Writes require server-side authorization, transactional locking, idempotency lookup before revision check, unique set identity, and canonical response persisted atomically with state. Identical request retry returns original response; changed payload with same request ID returns conflict. On stale revision fetch status, do not blindly retry. Never report success until server confirms. For ambiguous exercise/weight/reps ask a concise question. Use kg per dumbbell unless explicit total convention. No exercise recommendation beyond limits; still record already performed actuals.

Initial implementation order: read status, start, log, finish; then history, corrections, extras and program edits. Authentication and actual Android connector installation remain unverified. A tool specification is not a live MCP endpoint.


The preview API status includes `weightConvention` and `lastCompleted`, with the last completed bout's stored progression decision (or null for older records). The decision is persisted atomically with the bout; it is not guessed from a later load. The isolated lifecycle integration test drives the authenticated API with synthetic values and verifies partial resume, exact retries, stale conflict, and persisted hold/increase decisions. It does not certify external plugin or live Neon connectivity.
