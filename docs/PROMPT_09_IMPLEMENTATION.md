# Prompt 09: Automation Studio

This is a first slice, not the whole specification.

## Design choice

| Option                                                        | Result                                                                                             |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Postgres run records, advanced by the existing mission worker | **Chosen.** No new service; reuses row-level security, the model gateway and tenant loop.          |
| Temporal                                                      | Durable timers and replay, but a new cluster to operate and secure for graphs of at most 30 steps. |
| BullMQ or Trigger.dev                                         | Adds Redis or a second control plane next to Postgres, with state in two places.                   |

Revisit if runs need sub-second timers or thousands of concurrent steps. No load test has been done.

## How it connects

Definition (`src/domain/workflow`) → API (`/v1/studio`) → `workflow_runs` → mission worker.
Action steps create records in the Action Engine, specialist steps create Workforce missions, and
notifications go to the existing inbox. Their approval, limit and evidence rules apply unchanged.
The simulator and the runtime share one `advance` function.

## Status

| Feature                                                             | Status                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Graph schema, validation, branches, parallel steps                  | Verified in test                                                                |
| Manual, scheduled (time zone aware) and signed-webhook triggers     | Verified in test                                                                |
| Publish, immutable versions, rollback, pause, resume, cancel, retry | Verified in test                                                                |
| Editor (canvas and list), publish, run, notification                | Verified locally in Chromium with a real database and worker                    |
| Approval and action steps                                           | Verified in test; the browser action itself is stood in for in the studio tests |
| AI steps and AI drafting                                            | Verified with a stand-in model only; no live model                              |
| Specialist mission step                                             | Implemented, unverified end to end                                              |
| Mobile                                                              | Responsive web checked at 390 px; no native app or push                         |

## Added in the second slice

Reusing a saved automation as building blocks (copied in, not linked), export and import as JSON,
a review of unsaved changes, skip-or-queue for unfinished scheduled runs, a token limit per run,
30-day run counts and duration per automation, and on-request suggestions from repeated specialist
requests. Verified in test.

## Not implemented

Loops, subworkflows, map/reduce, compensation, email/calendar/file triggers, the other overlap choices, skill compiler and skills registry, per-workflow money budgets, staged environments,
recording, device execution, unprompted suggestions, self-optimization, a composite health score,
OpenTelemetry. Nothing is deployed.

## Operating notes

- Apply `backend/contabo/studio-schema.sql` to an existing database; new installs get it from `init.sh`.
- Webhooks: send `x-trinity-timestamp` (unix seconds), `x-trinity-event` (unique id) and
  `x-trinity-signature`, the hex HMAC-SHA256 of `timestamp.event.body` with the workflow secret.
  Publishing a webhook workflow needs `TRINITY_BYOK_VAULT_KEY`.
- Plans: Pro and Omni. Limits: 10/50 workflows, 100/500 runs per day, 30 steps.

## Slice 09A — Runtime integrity and certification gates

Implemented in this change; production rollout remains gated on isolated PostgreSQL CI,
frontend CI, schema-upgrade rehearsal and owner-authorized deployment.

- Serialize admission, leases, approval decisions and cancellation through the existing workspace
  lock. Check current workspace tier, pause, enabled state and pinned generation at execution time.
- Record model and delegated-effect intents before requesting external work. Refuse new work
  for a stopped parent. Do not infer a successful effect from incomplete or unverified evidence.
- Bind approvals to the pinned version, node, generation, message digest, pending status and
  seven-day expiration; a child action cannot be approved through the workflow approval endpoint.
- Archive deleted workflows, preserving versions, runs and events. Cancel pending children
  transactionally, including durable intents whose child ID was never checkpointed. Already
  submitted external effects cannot be guaranteed reversible.
- Reserve a conservative UTF-8 byte/framing bound plus output capacity before each model request.
  Serialize capped AI steps to release unused capacity between them; provider-reported usage
  settles the ledger. Unexpected or interrupted usage requires reconciliation rather than blind
  replay. This is not a provider-specific tokenizer or a currency budget. Delegated agent nodes
  in capped graphs are rejected until nested budget propagation exists.
- Validate action inputs against the authoritative registry, disallow unbound graph references,
  reject prototype IDs and invalid positions/limits, and define deterministic DST gap/fold policy.
- The dry-run endpoint accepts explicit samples and failure injection, never invokes real tools,
  and returns a simulated trace. Run readback includes redacted invocation and approval metadata.
- Deterministic integration fixtures run with production consumers stopped in the disposable CI
  stack; explicit concurrent claim regression coverage tests multi-worker contention.
- Migration: back up and verify no orphaned pinned version references before applying the updated
  Contabo schema. Existing pending approvals lacking an approval row acquire one on the next
  eligible worker poll. Test a restored database before deployment. Never apply to production
  implicitly.

### Remaining gates (not claimed implemented by 09A)

Nested subworkflows and runtime skill invocations; canonical reconciliation UX;
compensation for irreversible effects; per-provider/currency budgets and delegated allocation;
event connectors, dead-letter/operator observability, controlled loops/map-reduce, staging and
release management, production load/security tests, native-device commissioning and real external
provider evidence. The existing graph is intentionally a bounded DAG, not a general code runner.

## Slice 09B — Versioned reusable skill library

- Tenant-scoped registry and immutable version rows. The application role can insert versions
  but cannot update or delete them. Archive prevents future compilation without erasing history.
- Save a valid workflow as a reusable skill (its trigger is normalized to manual), add a new
  immutable version, select an exact version and compile into a host draft. No independent
  execution, hidden model call, scheduling, or publication occurs during compilation.
- The shared compiler allocates fresh node IDs, rewrites internal references, preserves the host
  trigger and carries forward the stricter token ceiling. Reject invalid anchors, excess nodes
  or edges and invalid compiled graphs. The existing workflow publisher remains the gate.
- Bilingual editor controls for the library, version selection, insertion, version creation and
  archive. Plans: 20 active skills for Pro, 100 for Omni, at most 50 versions per skill.
- Integration regressions cover immutable versions, exact-version compilation, same-tenant
  isolation, idempotent identical versions, archive behavior and zero execution at compile time.
- This is compile-time reusable content, not dynamic nested execution or a third-party code
  marketplace. Nested input/output contracts and runtime skill dependencies remain future work.
