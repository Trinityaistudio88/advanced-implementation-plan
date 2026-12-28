# Prompt 09C — persistent runtime

This is **not** the whole of Prompt 09C. It arrived in pull requests #9, #10 and a hardening follow-up.
Nothing is deployed, no production database was touched, and no scenario is certified as VERIFIED
because nothing has run against live services.

## 1–2. Starting point and gaps (main at d2a66fb)

Already there: durable runs with leases, idempotent delegation, approvals bound to a digest,
version pinning, signed webhooks, simple schedules, one model gateway, the actions engine,
workforce missions, a skill registry and page watching.

Missing: spending limits, cron, nested and repeating steps, memory step, failure handling, event
triggers, standing permissions, long-running objectives, an evidence check, repair suggestions,
corrections that change later behaviour, quiet hours, an overview screen, run traces and provider
fallback. The review covered the automation, gateway, mission, memory, action and notification
paths; it was not a line-by-line audit of the repository.

## 3. Architectural decisions

| Question                 | Chosen                                                                     | Rejected                                                                        |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Orchestration            | Extend the Postgres engine                                                 | A new queue or Temporal (second source of truth); a separate app                |
| Budget                   | Check in `reserve` under the workspace row lock                            | Per-caller checks; a second ledger                                              |
| Money                    | Operator-set prices; unpriced models refused under a money limit           | Built-in price list that goes stale                                             |
| Failover                 | Only when a provider turned the call away before running                   | Retrying unknown outcomes (double billing); switching a customer's own provider |
| Nested and repeated work | Child runs of the same engine                                              | Inlined graphs (lose version pinning)                                           |
| Events                   | Watch a read-only action; follow another run                               | New per-service pollers                                                         |
| Standing permission      | Limited uses and days, bound to exact arguments (reads may bind to a tool) | Blanket "always allow"                                                          |
| Objective "done"         | Owner attaches completed runs; a second model may only advise              | Completing on a model's word                                                    |
| Repair                   | Suggest a draft; code refuses new effects or a changed approval path       | Self-publishing fixes                                                           |
| Learning                 | Owner-saved notes per automation                                           | Silent self-modification                                                        |
| Traces                   | Read the existing journals; root run id is the trace id                    | A second event store                                                            |

Data flow: trigger → `startRun` → worker lease → node → (model: `gateway.reserve` → budget →
provider) / (effect: action engine → approval or standing permission) / (child: `startRun`) →
`finish` → breaker, follow-up runs, notification → inbox (quiet hours) and Command Center.

## 4–6. Files

Created: `backend/contabo/authorizations.ts`, `backend/contabo/budget.ts`, `backend/contabo/command.ts`, `backend/contabo/inbox-preferences.ts`, `backend/contabo/objective-verify.ts`, `backend/contabo/objectives.ts`, `backend/contabo/persistent.test.ts`, `backend/contabo/studio-learning.ts`, `backend/contabo/studio-lifecycle.ts`, `backend/contabo/studio-testkit.ts`, `backend/contabo/studio-trace.ts`, `backend/contabo/studio-watch.ts`, `src/domain/objectives.ts`, `src/domain/quiet-hours.ts`, `src/domain/workflow/cron.ts`, `src/domain/workflow/failure.ts`, `src/domain/workflow/repair.ts`, `src/integrations/LiveAuthorizations.tsx`, `src/integrations/LiveBudget.tsx`, `src/integrations/LiveCommand.tsx`, `src/integrations/LiveInboxPreferences.tsx`, `src/integrations/LiveLessons.tsx`, `src/integrations/LiveObjectives.tsx`, `src/test/quiet-hours.test.ts`, `src/test/repair.test.ts`, `src/test/schedule.test.ts`.

Modified: `.github/workflows/contabo-backend.yml`, `backend/contabo/actions-schema.sql`, `backend/contabo/actions.ts`, `backend/contabo/automation-schema.sql`, `backend/contabo/automation.ts`, `backend/contabo/connections.ts`, `backend/contabo/gateway.ts`, `backend/contabo/intelligence-schema.sql`, `backend/contabo/intelligence.ts`, `backend/contabo/memory.ts`, `backend/contabo/mission-engine.ts`, `backend/contabo/server.ts`, `backend/contabo/studio-engine.ts`, `backend/contabo/studio-schema.sql`, `backend/contabo/studio.test.ts`, `backend/contabo/studio.ts`, `src/domain/workflow/edit.ts`, `src/domain/workflow/graph.ts`, `src/i18n/es.ts`, `src/integrations/LiveActions.tsx`, `src/integrations/LiveAutomation.tsx`, `src/integrations/LiveStudio.tsx`, `src/integrations/LiveWorkspace.tsx`.

Consolidated: run start, suspend and cascade logic moved to `studio-lifecycle.ts`; test fixtures
moved to `studio-testkit.ts`. No package dependencies were added.

Second round added: `backend/contabo/runtimes/composite.ts`, `backend/contabo/studio-missions.ts`,
`backend/contabo/studio-permissions.ts`, `src/domain/workflow/playbooks.ts`,
`src/integrations/LivePlaybooks.tsx` and their tests. It adds two columns to `objectives`
(`autopilot_per_day`, `autopilot_until`), so `studio-schema.sql` must be run again.

Third round: up to three files per pull request, `runtimes/egress.ts` no longer lets a plain-HTTP
proxy connection be reused (the cause of the intermittent MCP test failure), a restart drill that
kills a real worker process (`restart.test.ts`) and prompt-injection tests. No new migration.

Fourth round: push notifications. `public/sw.js` (notifications only; the repository rule was
changed with the owner's approval), `backend/contabo/push.ts`, `web-push.ts`, `push-worker.ts`,
`push-keys.ts`, `src/domain/push.ts`, `src/integrations/push.ts`, `LivePush.tsx` and tests. It adds
table `push_subscriptions` and column `workspace_notifications.pushed_at`, so run
`automation-schema.sql` again, and a new `push-worker` service.

To turn push on: run `docker compose run --rm api bun backend/contabo/push-keys.ts`, put the three
lines in `.env` with a real contact address, then `docker compose up -d --build`. Without them the
screen says push is not set up. Only a notice's title is sent; quiet hours hold it; signing out
removes the device's subscription (an expired session does not).

Fifth round: the existing skill library gained save-from-successful-run (the published steps that
ran, not the current draft), a description, a manifest derived from the definition (tools, fixed
actions, base risk, inputs, outputs, model steps), search, and export and import of a
`trinity.skill/1` file. Import refuses unknown fields and validates the graph; it runs, schedules
and permits nothing. It adds `workflow_skills.description` and
`workflow_skill_versions.source_run_id`, so run `studio-schema.sql` again. Not built: activating a
skill by natural language, stored test cases and usage examples, typed input and output schemas,
and agent-specific or shared skills. Token cost covers the saved run's own steps only.

## 7. Database migrations

As the schema owner, back up, then run `intelligence-schema.sql`, `automation-schema.sql`,
`actions-schema.sql` and `studio-schema.sql`, then restart the API and workers. All are additive
and safe to re-run. New tables: `workspace_budgets`, `objectives`, `objective_workflows`,
`objective_events`, `workflow_lessons`, `action_authorizations`, `inbox_preferences`, each with
forced row-level security. Rehearsed on PostgreSQL 16 (production uses 17): schema from `main`,
seeded with workflows and runs, upgraded twice, rows preserved, tests run afterwards. To roll
back, stop workers first: old code does not know about child runs.

## 8. API (tenant-scoped, session authenticated)

| Route                                                                                   | Purpose                                                                     |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `GET, POST /v1/budget`                                                                  | Token and USD-cent limits: `daily`, `monthly`, `dailyCents`, `monthlyCents` |
| `GET, POST /v1/objectives`                                                              | List; create                                                                |
| `POST /v1/objectives/:id/link\|evidence\|update\|complete\|abandon\|verify`             | Objective commands; `verify` is advisory                                    |
| `POST /v1/studio/workflows/:id/resume-triggers`                                         | Re-arm a suspended automation                                               |
| `GET /v1/studio/runs/:id/trace`                                                         | Run tree with model, action and mission spans                               |
| `POST /v1/studio/runs/:id/repair`                                                       | Suggested draft; saves nothing                                              |
| `GET, POST /v1/studio/workflows/:id/lessons`, `POST /v1/studio/lessons/:id/delete`      | Owner notes                                                                 |
| `POST /v1/actions/:id/authorize`, `GET /v1/actions/authorizations`, `POST …/:id/revoke` | Standing permissions                                                        |
| `POST /v1/automation/preferences`                                                       | Quiet hours, digest time, timezone                                          |
| `GET /v1/command`                                                                       | Overview and pending decisions                                              |
| `POST /v1/studio/workflows/:id/authorize`                                               | Level 3: `uses`, `days` for the published version                           |
| `POST /v1/objectives/:id/autopilot`                                                     | Level 4: `perDay` (1–24), `days` (1–30); 0 stops                            |

Operator setting: `TRINITY_MODEL_PRICES_JSON` = `{"model-id":{"input":1,"output":2}}` in USD per
million tokens. Without it, a money limit blocks all model calls.

## 9–14. Capabilities

- Agents: unchanged; workflows still delegate to workforce missions. No Hermes adapter.
- Workflows: `recall`, `workflow` and `each` steps; "if it fails, run"; cron; GitHub webhooks;
  watching a read; starting after another automation; nesting depth 3; 20 items per repeat.
- Recovery: lease takeover, idempotent children and events, failure breaker, emergency stop
  (also revokes standing permissions). Unknown outcomes are never replayed.
- Security: tenant isolation on every new table; repair guard; model output never grants
  permission; risk 4–5 actions cannot be pre-authorized.
- Autonomy: level 0 is `ask_always`, level 1 `read_automatically`, level 2 standing permissions.
  Level 3 pre-approves one published version's steps for a limited number of uses and days; steps
  above risk 3, or that change something with values produced during the run, still ask. Level 4
  lets an active objective start its linked automations within a daily and time limit.
- Ready-made: morning briefing (calendar, unread mail, open tasks, optional GitHub issues) and a
  fix of up to three owner-named files that opens a pull request (at most 3,500 characters each,
  never `.github`, never merged).
- Frontend: Command Center with Pulse and approve/reject, objectives, autopilot, budgets, standing
  permissions, lessons, quiet hours, Spanish strings. The existing graph canvas already colours
  steps by run state.
- Existing GitHub and Google connections must be refreshed and the new operations enabled.
- Mobile: layouts use the existing responsive components. Checked at 390px width in headless Chrome with mocked data;
  not on a physical phone.

## 15–17. Tests, CI, deployment

| Check                                         | Result                |
| --------------------------------------------- | --------------------- |
| `bun run test`                                | 220 passed            |
| Backend integration tests (local Postgres)    | 104 passed            |
| `tsc` (web and backend)                       | Clean                 |
| `bun run lint`                                | 0 errors, 15 warnings |
| `bun run build`                               | Succeeded             |
| New screens in headless Chrome at phone width | Rendered, mocked data |
| axe-core, WCAG 2.2 AA, new live screens       | 0 violations (a)      |
| Keyboard focus and overflow, same screens     | No issue found (a)    |
| Screen reader and device testing; performance | Not run               |
| Deployment                                    | None                  |

(a) Command Center, Studio, Objectives, Automation, limits and authorizations with mocked data in
headless Chrome at 390 px, dark and light. Automated checks cover only part of WCAG.

CI results for the latest commit are on the pull request.

Both intermittent tests in `runtimes/actions.test.ts` are fixed. The MCP one was a reused proxy
connection (see the egress guard). "A watched page notifies once…" raced the clock: a new watch is
due at the database's `now()`, which can read a millisecond ahead of the test process, so the first
pass sometimes skipped it.

## 18–19. External integrations and blockers

| Item                                   | What is needed                                           |
| -------------------------------------- | -------------------------------------------------------- |
| Push notifications                     | Operator keys on the server, then a test on real devices |
| Dollar limits                          | `TRINITY_MODEL_PRICES_JSON` set by the operator          |
| Device events, cross-device bridge     | A device client                                          |
| Hermes adapter                         | A separately hosted, isolated Hermes runtime             |
| Live email, calendar and GitHub checks | Real accounts and authorization                          |

Not implemented: device events, Hermes adapter, general prompt-injection
certification.

Limits: recalled text stays in run history after the memory is deleted; recall is a literal match;
repairs of flows with approvals may change labels and settings but not the shape.

## 20. References

Pull request #9 (`claude/persistent-runtime-09c`) and the follow-up from
`claude/prompt-09c-remaining`.

## Certification matrix (§23)

| Scenario                | Status                          | Evidence or gap                                                       |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------- |
| A Morning briefing      | IMPLEMENTED — NOT LIVE VERIFIED | Playbook validates; no real calendar or mail account                  |
| B GitHub inspection     | IMPLEMENTED — NOT LIVE VERIFIED | Events, issues, pull request of up to three files; stand-in tests     |
| C Background execution  | IMPLEMENTED — NOT LIVE VERIFIED | Server worker                                                         |
| D Worker failure        | IMPLEMENTED — NOT LIVE VERIFIED | Lease takeover tests                                                  |
| E Provider failure      | IMPLEMENTED — NOT LIVE VERIFIED | Fallback test with simulated provider                                 |
| F Cross-device approval | PARTIAL                         | Approve from any browser; push not tried on devices; no bridge        |
| G Skill creation        | IMPLEMENTED — NOT LIVE VERIFIED | Save a successful run, review, export, import (tests); no voice       |
| H Learning              | IMPLEMENTED — NOT LIVE VERIFIED | Owner note reaches the next model step (test)                         |
| I Spending protection   | IMPLEMENTED — NOT LIVE VERIFIED | Token and money ceiling tests                                         |
| J Malicious instruction | IMPLEMENTED — NOT LIVE VERIFIED | Planted text cannot pre-approve or redirect (tests); not a full audit |
| K Duplicate webhook     | IMPLEMENTED — NOT LIVE VERIFIED | Idempotency tests                                                     |
| L Emergency stop        | IMPLEMENTED — NOT LIVE VERIFIED | Runs, schedules, events, permissions                                  |
| M Restart recovery      | IMPLEMENTED — NOT LIVE VERIFIED | Killed worker process drill: reads redone, changes not replayed       |
| N Version migration     | IMPLEMENTED — NOT LIVE VERIFIED | Pinned versions; local upgrade rehearsal                              |

## Operations

- Command Center reports whether each background service has been heard from in the last five
  minutes, what needs recovery (paused after failures, unknown outcome, not picked up) and the next
  five scheduled runs.
- Objective deadlines (within 3 days or passed), 80% of an AI limit and actions awaiting approval
  raise one inbox notice each.
- `TRINITY_RETENTION_DAYS` (30 or more, unset by default) deletes read notices only. Runs,
  approvals and evidence are kept.
- `backend/contabo/backup.sh` and `RECOVERY.md`. A backup and restore was rehearsed against a local
  PostgreSQL 16; it has not been run on the production server, and no schedule is installed there.
- Upgrading needs `automation-schema.sql` applied again (adds `worker_heartbeats`).

## Skill examples and activation

- A skill version stores up to 10 examples (input and optional required text). Each is a dry run;
  a version that fails one is refused. They travel with exported skill files.
- "Use the <name> skill" (English or Spanish) returns that skill as a draft without a model call.
  It still has to be reviewed and published.
- Not built: typed input and output schemas, and skills restricted to one agent.
- Upgrading needs `studio-schema.sql` applied again (adds `examples`).
