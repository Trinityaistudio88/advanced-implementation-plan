# Prompt 07 — persistent agent workforce

This is a first implementation of the core of Prompt 07. It is not the whole prompt; the status table says what is missing.

## Design decisions

| Question      | Chosen                                                           | Alternatives rejected                                                                                                                              |
| ------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Queue         | PostgreSQL rows claimed with leases and `FOR UPDATE SKIP LOCKED` | Redis/BullMQ (second datastore, job state and tenant data can diverge); Temporal (strong durability, too much to operate on one VPS)               |
| Planning      | Deterministic rules and phased DAG                               | LLM planner (costs a call before approval, untestable routing, prompt-injectable); user-drawn workflows (does not meet "assemble the team for me") |
| Model access  | One gateway (`gateway.ts`) used by chat and missions             | A second client for agents (duplicated metering)                                                                                                   |
| Documentation | This file, the API file and the handoff                          | Thirteen separate files that would repeat each other                                                                                               |

Cost of the choice: routing is keyword based (English and Spanish), so unusual wording can pick a weaker team. The plan is shown before anything runs.

## Architecture and data flow

Browser → web app `/v1/*` proxy → API (`workforce.ts`) → PostgreSQL ← mission worker (`mission-engine.ts`) → gateway → model.

1. `POST /v1/workforce/missions` classifies the objective, selects specialists and returns a plan and call estimate.
2. The customer approves. The worker claims ready tasks within plan concurrency and budget.
3. Each task sees only its objective, dependency results and explicitly selected memory, all as untrusted data.
4. Deterministic checks and an independent reviewer produce findings. Corrections are bounded; open issues stay visible.
5. The deliverable is stored with a SHA-256 checksum and can be downloaded.

Pure rules (registry, selection, planning, states, verification, limits) live in `src/domain/workforce`.

## Security and reliability

Row-level security on every new table; server-side tier limits; idempotent creation; rate limit; specialists have no tools and cannot act outside the product. A crashed worker's task is retried only when no model reservation could have been billed; otherwise it waits for review. Mission content is not encrypted at rest beyond what the host provides.

## Upgrading an existing database

Back up, then run `backend/contabo/workforce-schema.sql` as the schema owner. It is safe to re-run and also repairs `inference_runs.usage` and `automation_runs.outcome` rows previously stored as JSON strings. Start the `mission-worker` service.

## Status

| Capability                                                                          | Status                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Registry (60 specialists), selection, plan limits                                   | Implemented and tested                                  |
| Durable missions, leases, retries, pause/resume/cancel                              | Implemented and tested against PostgreSQL               |
| Verification and correction loop                                                    | Implemented, tested with a scripted model               |
| Workforce screen, custom specialists, teams                                         | Implemented, checked in a browser with a scripted model |
| Real model output quality                                                           | Not verified                                            |
| LLM planning, agent messaging, re-planning, quality scores, learning beyond ratings | Not implemented                                         |
| Command center, studios, visualization, voice, proactive engine, Hermes/OpenJarvis  | Not implemented                                         |
| Credit budgets, websockets, metrics/tracing, performance and accessibility tests    | Not implemented                                         |

## Added 2026-12-28 (second round)

Implemented and tested locally: typed, capped agent messages (handoff, correction request); plan
revision with immutable versions before work starts; measured rubric scores; specialist performance
from the workspace's own missions; agent version history (API); action evidence as mission sources.

Still **not** implemented: model-based intent classification and planning, encryption of mission
content at rest, natural-language agent creation and templates, team leaders and shared knowledge,
separate studio/command-centre screens and cinematic visualization, chat control, voice missions,
proactive engine, Hermes/OpenJarvis adapters, money budgets, push events, tracing, OpenAPI file,
performance tests, evidence for scenarios A-J as written. Not verified: a live model, deployment.
Where an earlier table in this file lists a now-added item as missing, this section supersedes it.
