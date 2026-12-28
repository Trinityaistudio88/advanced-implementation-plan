# Prompt 09C — implementation and certification report

**Not certified complete.** Current phone, security, speed and purchase status: `CERTIFICATION.md`. The work is merged into `main` and passes CI. Nothing is deployed, no
production database was touched, and nothing has run against live accounts or real devices, so no
product requirement is marked VERIFIED.

Status key: **V** verified (build or test fact), **INLV** implemented, not live verified,
**P** partial, **B** blocked on something outside the repository, **NI** not implemented.

## 1–2. Starting point (main at d2a66fb)

Already there: durable runs with leases, idempotent delegation, approvals bound to a digest,
version pinning, signed webhooks, simple schedules, one model gateway, the actions engine,
workforce missions, a skill registry and page watching. Gaps were found by reading the automation,
gateway, mission, memory, action and notification paths. This was not a line-by-line audit of the
repository, and no full seven-way classification was produced.

How the services communicate (all through PostgreSQL, one source of state):

```
browser ──/v1──> api ──> PostgreSQL <── worker (schedules, inbox, warnings)
                  │           ^ ^ <──── mission-worker (workflows, agents) ──> model providers
                  │           | └────── action-worker ──> browser / connected apps
                  │           └──────── push-worker ──> push services
                  └──> model providers (drafting, repair, verification)
```

## Certification matrix by requirement

| §   | Requirement                 | Status | Evidence or gap                                                                                                                                                                                  |
| --- | --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Extend the existing system  | V      | No new app, queue, router, memory or workforce; no package dependencies added                                                                                                                    |
| 2   | Repository audit            | P      | Targeted review only (above)                                                                                                                                                                     |
| 3   | One automation architecture | INLV   | Every trigger goes through `startRun`; every effect through the action engine. No Hermes adapter                                                                                                 |
| 4   | Durable execution           | INLV   | Leases, idempotency, checkpoints; killed-worker drill. Fewer named states than the spec lists                                                                                                    |
| 5   | Workflow graphs             | P      | Branch, loop over items, nested, wait, approval, question, verify, memory, format, failure path, required typed inputs. No generic API, database, device or media node; no typed outputs         |
| 6   | Natural-language compiler   | P      | Draft and change with AI, validated, then reviewed and published. No cost estimate or permission preview; "stop for two weeks" is a button                                                       |
| 7   | Triggers                    | P      | Dates, cron with time zones, webhooks, GitHub events, watching a read, after another run, days before an objective deadline. No device triggers; no holiday calendar                             |
| 8   | Persistent missions         | P      | Objectives with criteria, evidence, deadline, priority, risks, next action, autopilot. No per-objective budget or decision log screen                                                            |
| 9   | Agent orchestration         | INLV   | Existing workforce: parallel tasks, review, limits, owner's agent cap. No Hermes                                                                                                                 |
| 10  | Self-healing                | P      | Backoff, safe provider fallback, lease takeover, failure breaker, health view, ten failure classes, no replay of unknown outcomes. Dead letters only in missions                                 |
| 11  | Governed self-repair        | P      | Repair drafts for workflows; pull requests of up to three owner-named files. No autonomous reproduce, test and deploy loop                                                                       |
| 12  | Learning                    | P      | Owner notes per automation. No inferred-preference records with confidence                                                                                                                       |
| 13  | Model and resource routing  | P      | Token and money limits, preferred and blocked models, agent cap, fallback. No response cache or premium escalation rules                                                                         |
| 14  | Skills                      | P      | Versioned library, save a run, import and export, tested examples, start by name. No typed schemas or agent-restricted skills                                                                    |
| 15  | Cross-device                | P      | Same server state in any browser; push; approve anywhere. No device bridge or offline device queue; not tried on phones                                                                          |
| 16  | Command Center              | P      | Counts, decisions, objectives, health, recovery, upcoming runs, canvas, Pulse. No mission control view or new personalisation                                                                    |
| 17  | Notifications               | P      | In-app, push and optional email of unread notices, deduplicated, quiet hours, digest; deadline, budget, approval and stopped-service warnings. No messaging or voice channel; no security alerts |
| 18  | Autonomy and approvals      | INLV   | Levels 0–4; scoped, expiring, revocable permissions; risk 4–5 always asks                                                                                                                        |
| 19  | Evidence and verification   | P      | Run and action journals, verify step, advisory second model. No independent verifier for every consequential action                                                                              |
| 20  | Database and API            | INLV   | Forced row-level security, additive schema, optional retention of read notices                                                                                                                   |
| 21  | Infrastructure              | P      | Supervision, graceful stop, heartbeats, `/health/workers`, request metrics, stopped-service notice, preflight, encrypted backup and recovery guide. No host resource monitoring                  |
| 22  | Security                    | P      | Isolation, encrypted secrets, signed webhooks, egress guard, emergency stop, logout. No outside security audit                                                                                   |
| 23  | Scenarios A–N               | P      | Table below                                                                                                                                                                                      |
| 24  | Quality gates               | P      | Tests, types, lint, build, upgrade rehearsals pass. Performance, load, screen readers and devices not tested                                                                                     |
| 25  | This report                 | V      | Present                                                                                                                                                                                          |

## Scenarios (§23)

| Scenario                | Status                          | Evidence or gap                                                       |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------- |
| A Morning briefing      | IMPLEMENTED — NOT LIVE VERIFIED | Playbook validates; no real calendar or mail account                  |
| B GitHub inspection     | IMPLEMENTED — NOT LIVE VERIFIED | Events, issues, pull request of up to three files; stand-in tests     |
| C Background execution  | IMPLEMENTED — NOT LIVE VERIFIED | Server worker                                                         |
| D Worker failure        | IMPLEMENTED — NOT LIVE VERIFIED | Lease takeover tests                                                  |
| E Provider failure      | IMPLEMENTED — NOT LIVE VERIFIED | Fallback test with simulated provider                                 |
| F Cross-device approval | PARTIAL                         | Approve from any browser; push not tried on devices; no bridge        |
| G Skill creation        | IMPLEMENTED — NOT LIVE VERIFIED | Save a successful run, tested examples, start by name (tests)         |
| H Learning              | IMPLEMENTED — NOT LIVE VERIFIED | Owner note reaches the next model step (test)                         |
| I Spending protection   | IMPLEMENTED — NOT LIVE VERIFIED | Token and money ceiling tests                                         |
| J Malicious instruction | IMPLEMENTED — NOT LIVE VERIFIED | Planted text cannot pre-approve or redirect (tests); not a full audit |
| K Duplicate webhook     | IMPLEMENTED — NOT LIVE VERIFIED | Idempotency tests                                                     |
| L Emergency stop        | IMPLEMENTED — NOT LIVE VERIFIED | Runs, schedules, events, permissions                                  |
| M Restart recovery      | IMPLEMENTED — NOT LIVE VERIFIED | Killed worker process drill: reads redone, changes not replayed       |
| N Version migration     | IMPLEMENTED — NOT LIVE VERIFIED | Pinned versions; local upgrade rehearsal                              |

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

Also: `POST /v1/studio/runs/:id/answer`, `POST /v1/studio/workflows/:id/snooze`,
`GET, POST /v1/studio/skills…` (versions with examples, compile, archive), push subscription routes,
`POST /v1/budget` with `preferred`, `blocked`, `maxAgents`, and `update` on objectives with
`priority`, `risks`. There are no generated typed clients.

## 4–6. Files (since d2a66fb)

Created: `backend/contabo/RECOVERY.md`, `backend/contabo/authorizations.ts`, `backend/contabo/backup.sh`, `backend/contabo/budget.ts`, `backend/contabo/command.ts`, `backend/contabo/health.ts`, `backend/contabo/inbox-preferences.ts`, `backend/contabo/model-preferences.ts`, `backend/contabo/objective-verify.ts`, `backend/contabo/objectives.ts`, `backend/contabo/persistent.test.ts`, `backend/contabo/push-keys.ts`, `backend/contabo/push-worker.ts`, `backend/contabo/push.test.ts`, `backend/contabo/push.ts`, `backend/contabo/restart-child.ts`, `backend/contabo/restart.test.ts`, `backend/contabo/runtimes/composite.test.ts`, `backend/contabo/runtimes/composite.ts`, `backend/contabo/runtimes/egress.test.ts`, `backend/contabo/studio-learning.ts`, `backend/contabo/studio-lifecycle.ts`, `backend/contabo/studio-missions.ts`, `backend/contabo/studio-permissions.ts`, `backend/contabo/studio-testkit.ts`, `backend/contabo/studio-trace.ts`, `backend/contabo/studio-watch.ts`, `backend/contabo/warnings.ts`, `backend/contabo/web-push.ts`, `docs/PROMPT_09C_IMPLEMENTATION.md`, `public/sw.js`, `src/domain/objectives.ts`, `src/domain/push.ts`, `src/domain/quiet-hours.ts`, `src/domain/workflow/cron.ts`, `src/domain/workflow/failure.ts`, `src/domain/workflow/playbooks.ts`, `src/domain/workflow/repair.ts`, `src/domain/workflow/skill.ts`, `src/integrations/LiveAuthorizations.tsx`, `src/integrations/LiveBudget.tsx`, `src/integrations/LiveCommand.tsx`, `src/integrations/LiveDecision.tsx`, `src/integrations/LiveInboxPreferences.tsx`, `src/integrations/LiveLessons.tsx`, `src/integrations/LiveObjectives.tsx`, `src/integrations/LivePlaybooks.tsx`, `src/integrations/LivePush.tsx`, `src/integrations/LiveSkills.tsx`, `src/integrations/push.ts`, `src/test/older-backend.test.tsx`, `src/test/playbooks.test.ts`, `src/test/push.test.ts`, `src/test/quiet-hours.test.ts`, `src/test/repair.test.ts`, `src/test/schedule.test.ts`, `src/test/skill.test.ts`, `src/test/steps.test.ts`, `src/test/unattended-screens.test.tsx`.

Modified: `.github/workflows/contabo-backend.yml`, `AGENTS.md`, `backend/contabo/.env.example`, `backend/contabo/README.md`, `backend/contabo/actions-schema.sql`, `backend/contabo/actions.ts`, `backend/contabo/automation-schema.sql`, `backend/contabo/automation.ts`, `backend/contabo/compose.yml`, `backend/contabo/connections.ts`, `backend/contabo/gateway.ts`, `backend/contabo/intelligence-schema.sql`, `backend/contabo/intelligence.ts`, `backend/contabo/memory.ts`, `backend/contabo/mission-engine.ts`, `backend/contabo/runtimes/actions.test.ts`, `backend/contabo/runtimes/apps.ts`, `backend/contabo/runtimes/egress.ts`, `backend/contabo/server.ts`, `backend/contabo/studio-engine.ts`, `backend/contabo/studio-schema.sql`, `backend/contabo/studio-skills.ts`, `backend/contabo/studio.test.ts`, `backend/contabo/studio.ts`, `backend/contabo/tenant-loop.ts`, `backend/contabo/worker.ts`, `src/domain/actions/connectors.ts`, `src/domain/workflow/edit.ts`, `src/domain/workflow/graph.ts`, `src/i18n/es.ts`, `src/integrations/LiveActions.tsx`, `src/integrations/LiveAutomation.tsx`, `src/integrations/LiveStudio.tsx`, `src/integrations/LiveWorkspace.tsx`, `src/integrations/live/adapter.ts`.

Consolidated: run start, suspend and cascade logic moved into `studio-lifecycle.ts`, and test
fixtures into `studio-testkit.ts`. The skill library was moved out of `LiveStudio.tsx`.

## 7. Database changes and upgrading

Back up, then as the schema owner run `intelligence-schema.sql`, `automation-schema.sql`,
`actions-schema.sql` and `studio-schema.sql`, then `docker compose up -d --build`, then publish the
frontend. All changes are additive and safe to re-run. Upgrades were rehearsed on PostgreSQL 16
(production uses 17) with seeded workflows and runs preserved. To roll back, stop workers first:
old code does not know about child runs or the new step types.

## Operator settings

| Setting                                   | Effect                                                         |
| ----------------------------------------- | -------------------------------------------------------------- |
| `TRINITY_MODEL_PRICES_JSON`               | Needed for money limits; without it they block all model calls |
| Push keys (`push-keys.ts`)                | Without them push is off                                       |
| `TRINITY_RETENTION_DAYS`                  | 30 or more removes old read notices                            |
| `BACKUP_PASSPHRASE_FILE` with `backup.sh` | Encrypted backup; schedule it yourself. See `RECOVERY.md`      |

Existing GitHub and Google connections must be refreshed and the new operations enabled.

## 15–17. Tests, CI, deployment

| Check                                      | Result                                                 |
| ------------------------------------------ | ------------------------------------------------------ |
| `bun run test`                             | 236 passed                                             |
| Backend integration tests (local Postgres) | 121 passed                                             |
| `tsc` (web and backend)                    | Clean                                                  |
| `bun run lint`                             | 0 errors, 15 warnings                                  |
| `bun run build`                            | Succeeded                                              |
| CI `verify` and `isolated` on `main`       | Passed at 8c275fe                                      |
| New screens: axe-core WCAG 2.2 AA, 390 px  | 0 violations, mocked data, dark and light              |
| Screen readers, real devices, performance  | Not run                                                |
| Deployment                                 | None by this work. Lovable syncs `main`; not published |

## 18–19. What is needed from the owner

| To verify or finish               | Needed                                        |
| --------------------------------- | --------------------------------------------- |
| Any VERIFIED status               | Permission to deploy, then live runs          |
| Email, calendar and GitHub checks | Real accounts, connected and authorized       |
| Push                              | Keys on the server and a test on a real phone |
| Device actions                    | A device client to be chosen and built        |
| Hermes                            | A separately hosted, isolated Hermes runtime  |

Other limits: recalled text stays in run history after the memory is deleted; recall is a literal
match; repairs of flows with approvals cannot change their shape.

## 20. References

Pull requests #9 (37b8cbc), #10 (a53a299), #11 (293cc68), #12 (3c7f2ce), #13 (1345fb3),
#14 (3624925), #15 (595b4a5), #17 (1aabafc), #18 (006024c), #19 (8c275fe).
