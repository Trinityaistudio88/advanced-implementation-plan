# Prompt 09C — persistent runtime, increment 1

This increment closes six gaps in the existing Automation Studio. It is **not** the whole of
Prompt 09C. Nothing was deployed and no production database was touched.

## Starting point (main at d2a66fb)

| Capability                                                               | Before                      |
| ------------------------------------------------------------------------ | --------------------------- |
| Durable runs, leases, idempotent delegation, approvals, version pinning  | Implemented                 |
| Signed webhooks, interval/weekday schedules, pause/resume/cancel/retry   | Implemented                 |
| Single model gateway, actions engine, workforce missions, skill registry | Implemented                 |
| Workspace spending ceiling                                               | Missing                     |
| Cron expressions, nested workflows, memory step, failure breaker         | Missing                     |
| Objectives that outlive a run                                            | Missing                     |
| Quiet hours and similar notification preferences                         | Demo UI only (disconnected) |
| Hermes adapter                                                           | Missing (registered only)   |

The gap review covered the automation, gateway, mission, memory and action paths. It was not a
line-by-line audit of the whole repository.

## Design decisions

| Question          | Chosen                                            | Rejected                                                                                   |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Orchestration     | Extend the existing Postgres engine               | New queue or Temporal (second source of truth); separate automation app (forbidden)        |
| Budget            | Check in `reserve`, under the workspace row lock  | Per-caller checks (bypassable, duplicated); a second ledger (drifts from `inference_runs`) |
| Nested workflows  | A child run of the same engine                    | Inlining the child graph (loses version pinning); recursion in one lease (unbounded)       |
| Parent/child stop | Change child status so existing admission applies | New parent checks in every worker                                                          |
| Objective "done"  | Owner attaches a completed run to each criterion  | Model judges completion (the spec forbids completing from an AI summary)                   |

Data flow: trigger → `startRun` → worker lease → node → (model: `gateway.reserve` → budget →
provider) / (effect: action engine) / (child: `startRun`) → `finish` → breaker → notification.
`studio-lifecycle.ts` is the one place pause, resume and cancel reach children, actions, missions
and approvals.

## API (all tenant-scoped, session authenticated)

| Route                                                               | Purpose                                               |
| ------------------------------------------------------------------- | ----------------------------------------------------- |
| `GET /v1/budget`                                                    | `{limits:{daily,monthly},used:{day,month}}` in tokens |
| `POST /v1/budget`                                                   | `{daily,monthly}`, each null or 0..1e9                |
| `GET, POST /v1/objectives`                                          | List; create `{title,criteria[],deadline?}`           |
| `POST /v1/objectives/:id/link\|evidence\|update\|complete\|abandon` | `{workflowId}`, `{index,runId}`, `{nextAction}`       |
| `POST /v1/studio/workflows/:id/resume-triggers`                     | Re-arm a suspended workflow                           |

New definition fields: node types `recall {query}` and `workflow {workflowId,input?}`; optional
`trigger.schedule.cron` (5 fields). A suspended webhook answers 503 after signature verification.
Existing definitions are unchanged.

## Upgrading an existing database

Back up, then as the schema owner run `intelligence-schema.sql` and `studio-schema.sql`, then
restart the API and workers. Both are additive and safe to re-run. Rehearsed locally on
PostgreSQL 16 (production uses 17): schema from `main`, seeded, upgraded twice, rows preserved,
tests run afterwards. Rolling back the code leaves the extra columns and tables unused; stop
workers first, because old code does not know about child runs.

## Limits of what was built

- Budgets are in tokens, not money. Unsettled calls count at their maximum.
- Text returned by a `recall` step stays in run history after the memory record is deleted.
- Recall is a literal match over consented, non-sensitive, personal memory (5 results).
- Objective evidence proves a linked automation completed. The owner judges that it meets the
  criterion; there is no independent verifier.
- Nesting stops at depth 3. A child's input is a single `text` field.

## Verification

| Check                                      | Result                                       |
| ------------------------------------------ | -------------------------------------------- |
| `bun run test`                             | 204 passed                                   |
| Backend integration tests (local Postgres) | 73 passed on a fresh database                |
| `tsc` (web and backend)                    | Clean                                        |
| `bun run lint`                             | 0 errors, 15 warnings (same count as before) |
| `bun run build`                            | Succeeded                                    |
| GitHub CI on 7ecf8e7 (verify, isolated)    | Both passed                                  |
| New screens in a real browser, live use    | Not run                                      |

`runtimes/actions.test.ts` "MCP tools start disabled…" is flaky: it failed in some runs, including
one on unchanged `main`, and passed three times when run alone.

## Certification matrix (spec §23)

| Scenario                | Status                          | Note                                                                   |
| ----------------------- | ------------------------------- | ---------------------------------------------------------------------- |
| A Morning briefing      | PARTIAL                         | Schedule and notification exist; no calendar or mail aggregation added |
| B GitHub inspection     | PARTIAL                         | Not exercised                                                          |
| C Background execution  | IMPLEMENTED — NOT LIVE VERIFIED | Existing worker                                                        |
| D Worker failure        | IMPLEMENTED — NOT LIVE VERIFIED | Lease takeover tested, including nested runs                           |
| E Provider failure      | PARTIAL                         | Bounded retry exists; no new failover                                  |
| F Cross-device approval | PARTIAL                         | Server-side approvals; no device bridge or push                        |
| G Skill creation        | PARTIAL                         | Existing registry, unchanged                                           |
| H Learning              | NOT IMPLEMENTED                 |                                                                        |
| I Spending protection   | IMPLEMENTED — NOT LIVE VERIFIED | Token ceiling only                                                     |
| J Malicious instruction | PARTIAL                         | Recalled text tested as data; no general injection defence certified   |
| K Duplicate webhook     | IMPLEMENTED — NOT LIVE VERIFIED | Existing idempotency                                                   |
| L Emergency stop        | IMPLEMENTED — NOT LIVE VERIFIED | Existing workspace pause; tested for runs, schedules, events           |
| M Restart recovery      | IMPLEMENTED — NOT LIVE VERIFIED | State is in Postgres                                                   |
| N Version migration     | IMPLEMENTED — NOT LIVE VERIFIED | Pinned versions; local upgrade rehearsal                               |

## Still open

Loops, compensation and simulation changes; email, calendar, GitHub and device event triggers;
natural-language compiler work beyond the existing generator; governed self-repair and learning;
money budgets; provider failover; standing authorizations and autonomy levels; independent
verifier; quiet hours, digests and push on the live backend; cross-device bridge; Command Center,
canvas and Pulse work; Hermes adapter; tracing.
