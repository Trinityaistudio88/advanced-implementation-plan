# Prompt 09D continuation — first hardening batch

Baseline: main at 7e49906edc78105daf7f999dac8f1345f2f148d3 (merged PR #26). This is a continuation, not a replacement of existing systems.

## Changes in this batch

- Plugin disable cancels queued/running/waiting/paused pinned runs that reference its compiled skills, withdraws delegated work and records evidence. Admission, claim, publication, rollback, manual start, retry/resume and child execution check plugin revocation. An already-dispatched external operation cannot be undone. Explicitly copied steps without provenance remain ordinary workflow steps.
- Capability readiness checks the actual default self-hosted model configuration and model block list. Workflow and skill readiness is derived from referenced connections, model and sub-workflows; no second capability registry.
- n8n import rejects malformed topology, duplicate names, unknown endpoints and malformed connection shapes. Invalid conversion parameters fall back to a manual step rather than throwing.
- Regression cases cover plugin cancellation/reenable, unrelated workflows, model configuration and malformed imports.

No new database schema, production deployment, provider credentials or paid service activated. CI is required before merge. Local tests were not executed in this environment.

## Remaining work

| Package | Scope | Status |
| --- | --- | --- |
| 09D.1 | First runtime and import hardening | Proposed; CI required |
| 09D.1 | Reconcile open PRs #6 and #16; additional dependency and provenance tests | Pending |
| 09D.2 | Real Hermes runtime and governed execution adapter | Pending; runtime commissioning required |
| 09D.3 | Typed skill contracts, generated tests and verified skill optimization | Pending |
| 09D.4 | Scoped skill memory | Pending |
| 09D.5 | MCP OAuth/stdio/resources/prompts and reconnect guide | Pending |
| 09D.6 | Executable plugin isolation and deeper repository inspection | Pending |
| 09D.7 | OpenAPI, external n8n verification and semantic discovery | Pending |
| 09D.8 | Rich artifact formats | Pending |
| 09D.9 | Consent-based visual demonstrations | Pending |
| 09D.10 | Dedicated UX, accessibility and device verification | Pending |
| 09E | Security, load and live production certification | Pending |

Retain the existing entitlement architecture and PostgreSQL execution engine. Do not install unreviewed code, bypass authorization or claim live integration without evidence.
