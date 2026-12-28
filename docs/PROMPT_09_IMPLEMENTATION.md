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
