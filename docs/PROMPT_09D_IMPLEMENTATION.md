# Prompt 09D: skills factory, plugins and workflow intelligence

Status words are the ones the prompt asks for. "VERIFIED" means automated tests against a real
PostgreSQL database passed. Nothing here has been verified against the live server or any
third-party account.

## Starting state (audit)

Already present and kept as the only implementation of each job: workflow engine
(`studio-engine.ts`), skill library (`studio-skills.ts`), action and tool registry
(`src/domain/actions`), MCP client (`runtimes/mcp.ts`, Streamable HTTP, tools only at the time of the audit), agent
workforce, memory, model gateway with budgets.

Gaps: no single view of capabilities, no gap detection, no workflow import, four templates, no
documents outside missions, no skill packages, no per-skill results. No Hermes runtime exists in
the code; it is mentioned in documents only.

## Design review

```
screens -> /v1 -> capabilities.ts ---reads---> TOOLS, CONNECTORS, mcp_connections,
                                               skills, workflows, agents, history
                  artifacts.ts <---writes---- studio-engine.ts (artifact step)
                  plugins.ts  ----writes----> studio-skills.ts (the only skill writer)
```

| Choice | Alternative | Why this one |
| --- | --- | --- |
| Registry derived on each read | A `capabilities` table kept in step by writers | A table is a second source of truth that can claim what no longer works. Cost: several queries per read, bounded by per-tenant limits. |
| Packages are data (skills plus declared tools) | Executable plugins in a sandbox | Running third-party code needs process isolation this server does not have. |
| n8n converted into the existing engine | Embed or call an n8n runtime | One execution engine. Unsupported steps become explicit manual steps. A real n8n can still be connected through MCP. |

Weaknesses that remain: capability search is lexical, not semantic; reliability counts cover
connected-app actions, the model and automations, not every native ability; the registry is
rebuilt per request (O(capabilities + 90 days of actions)).

## Requirements

| Section | Status | Note |
| --- | --- | --- |
| 3 Capability registry | PARTIAL | Derived registry, honest statuses, search. No semantic embeddings, no declared fallbacks. |
| 4 Skill architecture | VERIFIED | Existing versioned skills and `trinity.skill/1` files; no folder packages with scripts. |
| 5 Skill factory | VERIFIED | Objective to reviewed draft (tools, approvals, dry run, gaps). An invalid draft is sent back once; only examples that pass are kept; saving is the owner's step. Tested with a stand-in model. |
| 6 Teach by demonstration | PARTIAL | Typed or spoken steps and up to 4 screenshots or single screen captures; inferred steps listed. No continuous screen or click recording. Image reading not verified with a real model. |
| 7 Gap analyzer | VERIFIED | Deterministic ability list; never installs anything. |
| 8 MCP | PARTIAL | Remote Streamable HTTP with legacy SSE fallback, tools, resources, prompts, permissions, revocation, reconnect after a refused token, config file import. No stdio or MCP OAuth. The SSE fallback has no automated test. |
| 9 Integration catalog | PARTIAL | 18 entries with real status. No per-integration detail page. |
| 10 Plugin engine | PARTIAL | Install, permission confirmation, digest, update, rollback, switch off. No executable plugins, no publisher signatures. |
| 11 GitHub importer | PARTIAL | Public metadata, licence and risk report. It does not audit source or vulnerabilities, and imports nothing. |
| 12 Hermes | NOT IMPLEMENTED | No Hermes runtime is installed or reachable. |
| 13 Interoperability | PARTIAL | n8n import with report, signed webhooks, MCP, OpenAPI 3 import (JSON only; bearer or header key; up to 50 operations; skipped operations are not yet listed on screen). No YAML. |
| 14 Template library | VERIFIED | 12 publishable templates in 5 categories. They use built-in steps only. |
| 15 Composition | VERIFIED | Existing sub-automation steps with depth limits and validation. |
| 16 Artifacts | VERIFIED | Versions, search, projects, edit, download, device share. Text formats only, shown as text. |
| 17 Skill memory scopes | PARTIAL | A remember or recall step can be private to its automation; other searches never see those notes. Scope is per automation, not per skill. |
| 18 Optimization | VERIFIED | Results per version, rollback suggestion, and proposed improvements that must pass the saved examples and may not add tools or remove approvals. Tested with a stand-in model. |
| 19 Router and cost | VERIFIED | Existing gateway, token limits and budgets; nothing buys credits. |
| 20 Frontend | PARTIAL | Added to the Actions screen; no separate Studio or Center pages. |
| 21 Mobile | IMPLEMENTED — NOT LIVE VERIFIED | Simulated iPhone 13 and Pixel 7: no overflow, no axe violations. No real device. |
| 22 Security | PARTIAL | Tenant isolation, data-only packages, fixed-host repository reads. No external review. |
| 23 Persistence and APIs | VERIFIED | Four new tables with forced row security. Not applied to the live database. |
| Image, video, voice and social providers | BLOCKED | Needs a provider account; connect its MCP server. |

## Certification scenarios

| Scenario | Status |
| --- | --- |
| A Natural-language skill | IMPLEMENTED — NOT LIVE VERIFIED: tested with a stand-in model |
| B Demonstration | PARTIAL: typed steps and screenshots, no recording |
| C MCP installation | IMPLEMENTED — NOT LIVE VERIFIED |
| D Credential expiry | VERIFIED for tool servers: refused token stops the action, flags the connection, notifies, and reconnects |
| E Workflow import | PARTIAL: conversion tested; behaviour not compared with a running n8n |
| F Unsupported node | VERIFIED |
| G Composition | VERIFIED |
| H GitHub proposal | PARTIAL: tested with stand-in responses |
| I Artifact and new version | VERIFIED |
| J Malicious plugin | VERIFIED for data packages: code, unknown fields and undeclared tools are refused |
| K Skill optimization | IMPLEMENTED — NOT LIVE VERIFIED |
| L Revocation | IMPLEMENTED — NOT LIVE VERIFIED |
| M Cross-device | IMPLEMENTED — NOT LIVE VERIFIED |
| N Provider failure | IMPLEMENTED — NOT LIVE VERIFIED |
| O Background execution | VERIFIED: workers run without any screen open |
| P Budget protection | VERIFIED |
| Q Plugin rollback | VERIFIED |
| R Gap recovery | PARTIAL: finds the gap and checks again after you connect; it does not resume by itself |

## Deploying

Back up, apply `backend/contabo/studio-schema.sql` again (additive only: four tables and two
nullable columns), rebuild and restart the API and workers, then publish the web app. Rollback is
the previous build; the new tables can stay.

## Checks

250 frontend tests, 132 backend tests on 19 files (action and browser tests included), type check, lint (0 errors), production
build, upgrade rehearsal from the previous main, simulated phone walk-through.
