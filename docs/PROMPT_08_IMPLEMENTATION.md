# Prompt 08: action engine (first phase)

**This is not all of Prompt 08.** It delivers a governed action path for public web pages and MCP
servers. Desktop, mobile, local intelligence, code execution and most app connectors are not built.

## Design review

Weaknesses before this work: no way to act outside the system; no approval bound to values; no
egress control. Options: (A) embed an agent framework as executor — fast, but a model picks steps
and policy sits inside third-party code; (B) Temporal plus per-tool workflows — see the ADR;
(C) a small engine that owns policy, with replaceable runtime adapters. **C chosen.**

## Components

| Layer               | File                                                             | Single responsibility                         |
| ------------------- | ---------------------------------------------------------------- | --------------------------------------------- |
| Registry and policy | `src/domain/actions/registry.ts`                                 | tools, input contracts, risk, states          |
| Address rules       | `src/domain/actions/network.ts`                                  | what is a public address                      |
| API                 | `backend/contabo/actions.ts`                                     | requests, approvals, connections, stop        |
| Engine              | `backend/contabo/action-engine.ts`                               | claim, re-check, execute, record              |
| Contract            | `runtimes/contract.ts`                                           | what every executor implements                |
| Browser             | `runtimes/browser.ts`, `remote-browser.ts`, `browser-service.ts` | isolated Chromium                             |
| MCP                 | `runtimes/mcp.ts`, `mcp-sync.ts`                                 | official SDK client, tool discovery           |
| Egress              | `runtimes/egress.ts`                                             | only public addresses, pinned at connect time |

The contract is deliberately smaller than the specification's nine methods: estimates live in the
registry, status and cancellation in the engine (lease and abort signal), reconciliation is a
customer decision. Methods with nothing real behind them were not added.

## Data flow

Screen → web proxy → API (validate, classify risk, digest) → `actions` row → customer approves that
digest → action worker claims (re-checks tier, stop, digest, MCP definition) → browser service or
MCP server, both through the egress guard → evidence and status in one transaction → screen.
A completed read can be attached to a mission (`actionIds`) and becomes its source material.

## Security

- Changes always need approval; read-only can be automatic only if the customer opts in.
- Failed changes become `outcome_uncertain` and are never retried automatically.
- Password fields are refused. No browser session is saved, so signed-in sites do not work.
- MCP tools start off. A changed definition turns the tool off. Server hints can only raise risk.
- MCP tokens are AES-256-GCM sealed to tenant, row and URL, and never returned.
- The browser runs without database, vault or model credentials, on its own networks.

**Open risks before production:** Chromium's own sandbox is off inside the container (add a seccomp
profile and enable it, or use a microVM); evidence is not encrypted at rest beyond the disk; there
is no retention or deletion schedule for evidence; page text given to a mission is untrusted data
and could try to mislead a model (the mission has no tools, so it cannot act on it).

## Cost

Request and claim are indexed lookups. The worker visits every active workspace each cycle,
O(workspaces); one action per workspace at a time. Each browser action uses a new context. Browser
memory is the bottleneck: scale the `browser` service. No load test was run.

## Operate

Set `TRINITY_BROWSER_TOKEN` (32+ random characters) and `TRINITY_BYOK_VAULT_KEY` for MCP tokens.
On an existing database run `workforce-schema.sql` then `actions-schema.sql`.
Logs: `action_finished`, `action_tick_failed`, `mcp_discovery_failed`. History: `action_events`.

## Tests

`bun test backend/contabo/` (real PostgreSQL, Chromium and MCP protocol; DNS and port redirected to
local fixtures) and `vitest`. CI runs the action tests in the worker image. No public website,
third-party MCP server or deployment was used.

## Gates

| Gate                                                                   | State                                                     |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| G0 audit, G1 dependencies                                              | Partial: root licences only for unadopted projects        |
| G2 contracts, G3 registry                                              | Partial: compact contract, static registry                |
| G4 security, G5 Playwright, G8 MCP                                     | Implemented, tested locally                               |
| G6 Browser Use, G7 Stagehand, G9 Hermes, G10 OpenJarvis, G13 OpenHands | Not implemented                                           |
| G11 desktop, G12 mobile                                                | Not implemented                                           |
| G14 durable, G15 one model gateway                                     | Implemented (existing gateway reused)                     |
| G16 commercial governance                                              | Partial: daily and connection caps, no money budgets      |
| G17 evidence, G18 recovery                                             | Implemented, tested locally                               |
| G19 frontend                                                           | Partial: one panel, no live browser view or device centre |
| G20 proactive and voice                                                | Not implemented                                           |
| G21 security, G22 end-to-end, G23 performance                          | Not certified                                             |
| G24 docs and GitHub                                                    | Partial: consolidated here rather than one file per topic |

Scenarios: E (MCP), G (worker loss), I (approval changed), J (stop) are tested. H (malicious site)
is only covered for private-network and credential attempts. A, B, C, D, F, K, L were not run.
App connectors (Gmail, Calendar, Slack, GitHub and the rest) are **not implemented**, except where a
provider offers its own MCP server with token authentication; OAuth is not supported.

## Follow-up: app connectors, watches and hardening

Verified against local fixtures only. No real GitHub, Slack, Notion, Telegram, Discord or Google
account has been used.

- Connectors: GitHub, Slack, Notion, Telegram, Discord (customer token) and Google (OAuth with
  PKCE; needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_APP_URL`). Each operation has a
  fixed read/change effect; changes need approval.
- Daily page watches that notify on change (Pro 5, Omni 20), 30-day evidence retention, record deletion.
- Optional AI specialist selection (one metered call; keyword rules are the fallback).
- Voice and document input on missions; chat can only stop actions or pause missions.
- The browser service runs Chromium with its process sandbox under Playwright's seccomp profile.

Still not built: desktop and mobile native control, local models, code execution agents, the other
listed connectors, encryption of mission content at rest.
