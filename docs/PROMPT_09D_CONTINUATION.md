# Prompt 09D continuation — first hardening batch

Baseline: PR #26, reconciled with concurrent merged PR #27 at b9862a33f3896cd37330078a1914c5e518d6e969. This is a continuation, not a replacement of existing systems.

## Changes in this batch

- Plugin disable cancels queued/running/waiting/paused pinned runs that reference its compiled skills, withdraws delegated work and records evidence. Admission, claim, publication, rollback, manual start, retry/resume and child execution check plugin revocation. An already-dispatched external operation cannot be undone. Explicitly copied steps without provenance remain ordinary workflow steps.
- Capability readiness checks the actual default self-hosted model configuration and model block list. Workflow and skill readiness is derived from referenced connections, model and sub-workflows; no second capability registry.
- n8n import rejects malformed topology, duplicate names, unknown endpoints and malformed connection shapes. Invalid conversion parameters fall back to a manual step rather than throwing.
- Regression cases cover plugin cancellation/reenable, unrelated workflows, model configuration and malformed imports.

PR #6's microsecond claim boundary is reconciled with current timestamp normalization and an explicit legacy-row regression. PR #16 still requires a separate selective review because its Guardian and checkout changes overlap subsequent main work.

No new database schema, production deployment, provider credentials or paid service activated. CI is required before merge. Local tests were not executed in this environment.

## Remaining work

| Package | Scope | Status |
| --- | --- | --- |
| 09D.1 | First runtime and import hardening | Merged in PR #28; post-merge CI green |
| 09D.1 | Reconcile open PR #16; additional dependency and provenance tests | Pending |
| 09D.2 | Real Hermes runtime and governed execution adapter | Partial; guarded remote run API adapter, runtime commissioning required |
| 09D.3 | Typed skill contracts; PR #27 adds generated examples, one repair attempt and improvement proposals | Partial |
| 09D.4 | Per-skill memory; PR #27 adds private per-automation memory | Partial |
| 09D.5 | MCP OAuth/stdio and SSE verification; PR #27 adds resources/prompts and reconnect | Partial |
| 09D.6 | Executable plugin isolation and deeper repository inspection | Pending |
| 09D.7 | External n8n verification and semantic discovery; PR #27 adds JSON OpenAPI import | Partial |
| 09D.8 | Rich artifact formats | Pending |
| 09D.9 | Continuous consent-based visual demonstrations; PR #27 adds screenshots | Partial |
| 09D.10 | Dedicated UX, accessibility and device verification | Pending |
| 09E | Security, load and live production certification | Pending |

Retain the existing entitlement architecture and PostgreSQL execution engine. Do not install unreviewed code, bypass authorization or claim live integration without evidence.

## 09D.2 — Hermes remote profile

The existing actions queue and encrypted connection vault now support a dedicated Hermes HTTPS origin with fixed capabilities, start, status, stop and cancel operations. All are disabled until enabled by the owner. Writes are destructive-risk actions requiring exact approval. Start is blocked unless the server operator sets both TRINITY_HERMES_WORKSPACE_ID and TRINITY_HERMES_START_ENDPOINT and matches the configured destination. The operator must commission a dedicated isolated Hermes profile with limited tools and a hard provider budget before enabling it.

A submitted action stores a remote run ID and admission evidence, not proof of remote completion. Status and control are separate actions. Local cancellation/stop cannot guarantee cancellation of a remote run already admitted; use remote stop or cancel and verify status. No automatic cross-provider spending, background polling, remote quota settlement or live provider provisioning is included. No new database schema is needed.
