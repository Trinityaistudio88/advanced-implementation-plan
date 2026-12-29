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
documents outside missions, no skill packages, no per-skill results. No Hermes runtime existed in
the code; it was mentioned in documents only.

## Design review

```
screens -> /v1 -> capabilities.ts ---reads---> TOOLS, CONNECTORS, mcp_connections,
                                               skills, workflows, agents, history
                  artifacts.ts <---writes---- studio-engine.ts (artifact step)
                  plugins.ts  ----writes----> studio-skills.ts (the only skill writer)
```

| Choice                                      | Alternative                                    | Why this one                                                                                                                                    |
| ------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry derived on each read               | A `capabilities` table kept in step by writers | A table is a second source of truth that can claim what no longer works. Cost: several queries per read, bounded by per-tenant limits.          |
| Code steps in a QuickJS WebAssembly sandbox | Node `vm`, or a container per run              | `vm` is not a security boundary; containers need host control the worker must not have. The guest gets one input string and returns one result. |
| n8n converted into the existing engine      | Embed or call an n8n runtime                   | One execution engine. Unsupported steps become explicit manual steps. A real n8n can still be connected through MCP.                            |

Weaknesses that remain: capability search is lexical, not semantic; reliability counts cover
connected-app actions, the model and automations, not every native ability; the registry is
rebuilt per request (O(capabilities + 90 days of actions)).

## Requirements

| Section                                  | Status                          | Note                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3 Capability registry                    | PARTIAL                         | Derived registry, honest statuses, search. No semantic embeddings, no declared fallbacks.                                                                                                                                                           |
| 4 Skill architecture                     | VERIFIED                        | Existing versioned skills and `trinity.skill/1` files. A step can run sandboxed code; there are no folder packages with script files.                                                                                                               |
| 5 Skill factory                          | VERIFIED                        | Objective to reviewed draft (tools, approvals, dry run, gaps). An invalid draft is sent back once; only examples that pass are kept; saving is the owner's step. Tested with a stand-in model.                                                      |
| 6 Teach by demonstration                 | PARTIAL                         | Typed or spoken steps, up to 4 screenshots, or a visible screen recording (desktop browsers) that keeps a still when the picture changes. A web page cannot see clicks or keys. Recording and image reading not tried with a real screen and model. |
| 7 Gap analyzer                           | VERIFIED                        | Deterministic ability list; never installs anything.                                                                                                                                                                                                |
| 8 MCP                                    | IMPLEMENTED — NOT LIVE VERIFIED | Streamable HTTP, legacy SSE, programs declared by the operator (stdio), OAuth sign-in with PKCE, refresh and revocation, tools, resources, prompts, config import. Tested against local stand-in servers only.                                      |
| 9 Integration catalog                    | PARTIAL                         | 18 entries with real status and an expandable detail (category, purpose, how to connect, matching actions). No account or usage history per entry.                                                                                                  |
| 10 Plugin engine                         | PARTIAL                         | Install, permission confirmation (running code must be declared), digest, update, rollback, switch off. Code runs only inside the sandbox. No publisher signatures.                                                                                 |
| 11 GitHub importer                       | PARTIAL                         | Public metadata, licence and risk report; on request, known vulnerabilities of direct npm packages from osv.dev (lowest version each range allows). No source audit, lock files or other ecosystems; imports nothing.                               |
| 12 Hermes                                | IMPLEMENTED — NOT LIVE VERIFIED | Guarded remote run adapter (see PROMPT_09D_CONTINUATION.md): all operations off until enabled, exact approval for changes, starts only when the operator commissions one workspace and endpoint. No Hermes instance was available.                  |
| 13 Interoperability                      | PARTIAL                         | n8n import with report, signed webhooks, MCP, OpenAPI 3 import in JSON or YAML (bearer or header key; up to 50 operations; skipped ones are listed).                                                                                                |
| 14 Template library                      | VERIFIED                        | 12 publishable templates in 5 categories. They use built-in steps only.                                                                                                                                                                             |
| 15 Composition                           | VERIFIED                        | Existing sub-automation steps with depth limits and validation.                                                                                                                                                                                     |
| 16 Artifacts                             | VERIFIED                        | Versions, search, projects, edit, download, device share. Markdown and CSV have a formatted preview that runs no markup and loads no images. Text formats only.                                                                                     |
| 17 Skill memory scopes                   | PARTIAL                         | A remember or recall step can be private to its automation; other searches never see those notes. Scope is per automation, not per skill.                                                                                                           |
| 18 Optimization                          | VERIFIED                        | Results per version, rollback suggestion, and proposed improvements that must pass the saved examples and may not add tools or remove approvals. Tested with a stand-in model.                                                                      |
| 19 Router and cost                       | VERIFIED                        | Existing gateway, token limits and budgets; nothing buys credits.                                                                                                                                                                                   |
| 20 Frontend                              | PARTIAL                         | A Skills page plus the Actions screen; no separate Studio or Center pages.                                                                                                                                                                          |
| 21 Mobile                                | IMPLEMENTED — NOT LIVE VERIFIED | Simulated iPhone 13 and Pixel 7: no overflow, no axe violations. No real device.                                                                                                                                                                    |
| 22 Security                              | PARTIAL                         | Tenant isolation, sealed tokens, outbound address checks, WebAssembly code sandbox with memory and time limits and no network or files. A declared local program is trusted and shares the worker container. No external review.                    |
| 23 Persistence and APIs                  | VERIFIED                        | Four new tables with forced row security. Not applied to the live database.                                                                                                                                                                         |
| Image, video, voice and social providers | BLOCKED                         | Needs a provider account; connect its MCP server.                                                                                                                                                                                                   |

## Certification scenarios

| Scenario                   | Status                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A Natural-language skill   | IMPLEMENTED — NOT LIVE VERIFIED: tested with a stand-in model                                                                           |
| B Demonstration            | PARTIAL: typed steps, screenshots and change-based screen stills; no click capture                                                      |
| C MCP installation         | IMPLEMENTED — NOT LIVE VERIFIED                                                                                                         |
| D Credential expiry        | VERIFIED for tool servers: refused token stops the action, flags the connection, notifies, and reconnects                               |
| E Workflow import          | PARTIAL: conversion tested; behaviour not compared with a running n8n                                                                   |
| F Unsupported node         | VERIFIED                                                                                                                                |
| G Composition              | VERIFIED                                                                                                                                |
| H GitHub proposal          | PARTIAL: tested with stand-in responses                                                                                                 |
| I Artifact and new version | VERIFIED                                                                                                                                |
| J Malicious plugin         | VERIFIED: undeclared code, unknown fields and undeclared tools are refused; sandboxed code reaches nothing and is stopped at its limits |
| K Skill optimization       | IMPLEMENTED — NOT LIVE VERIFIED                                                                                                         |
| L Revocation               | IMPLEMENTED — NOT LIVE VERIFIED                                                                                                         |
| M Cross-device             | IMPLEMENTED — NOT LIVE VERIFIED                                                                                                         |
| N Provider failure         | IMPLEMENTED — NOT LIVE VERIFIED                                                                                                         |
| O Background execution     | VERIFIED: workers run without any screen open                                                                                           |
| P Budget protection        | VERIFIED                                                                                                                                |
| Q Plugin rollback          | VERIFIED                                                                                                                                |
| R Gap recovery             | IMPLEMENTED — NOT LIVE VERIFIED: the request is kept and announced once when it can be built; drafting stays your step                  |

## Deploying

Back up, apply `backend/contabo/actions-schema.sql` and `studio-schema.sql` again (additive only:
four tables; new columns `mcp_connections.oauth`, `oauth_attempts.connection_id`, `nonce`,
`ciphertext`, and the two studio columns), rebuild and restart the API and workers (the images now
install the sandbox package), then publish the web app. Tool server sign-in needs
`PUBLIC_APP_URL`. Local programs are off unless `TRINITY_STDIO_SERVERS` is set. Rollback is the
previous build; the new tables and columns can stay.

## Checks

259 frontend tests, 146 backend tests on 19 files (action and browser tests included), type check, lint (0 errors), production
build, upgrade rehearsal from the previous main, simulated phone walk-through.
