# Prompt 09D continuation — first hardening batch

Baseline: PR #26, reconciled with concurrent merged PR #27 at b9862a33f3896cd37330078a1914c5e518d6e969. This is a continuation, not a replacement of existing systems.

## Changes in this batch

- Plugin disable cancels queued/running/waiting/paused pinned runs that reference its compiled skills, withdraws delegated work and records evidence. Admission, claim, publication, rollback, manual start, retry/resume and child execution check plugin revocation. An already-dispatched external operation cannot be undone. Explicitly copied steps without provenance remain ordinary workflow steps.
- Capability readiness checks the actual default self-hosted model configuration and model block list. Workflow and skill readiness is derived from referenced connections, model and sub-workflows; no second capability registry.
- n8n import rejects malformed topology, duplicate names, unknown endpoints and malformed connection shapes. Invalid conversion parameters fall back to a manual step rather than throwing.
- Regression cases cover plugin cancellation/reenable, unrelated workflows, model configuration and malformed imports.

PR #6's microsecond claim boundary is reconciled with current timestamp normalization and an explicit legacy-row regression. PR #16 was integrated selectively: session revocation, device-bound push, dated item alerts, operations fixes and the Guardian tests. Its checkout, backup and release-audit changes were left out because main already covers checkout recovery and backups.

No new database schema, production deployment, provider credentials or paid service activated. CI is required before merge. Local tests were not executed in this environment.

## Remaining work

| Package | Scope                                                                                               | Status                                                                                                                                               |
| ------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 09D.1   | First runtime and import hardening                                                                  | Merged in PR #28; post-merge CI green                                                                                                                |
| 09D.1   | Reconcile open PR #16; additional dependency and provenance tests                                   | PR #16 integrated selectively                                                                                                                        |
| 09D.2   | Real Hermes runtime and governed execution adapter                                                  | Partial; guarded remote run API adapter, runtime commissioning required                                                                              |
| 09D.3   | Typed skill contracts; PR #27 adds generated examples, one repair attempt and improvement proposals | Partial                                                                                                                                              |
| 09D.4   | Per-skill memory; PR #27 adds private per-automation memory                                         | Partial                                                                                                                                              |
| 09D.5   | MCP OAuth/stdio and SSE                                                                             | Built and tested against stand-ins; not live verified                                                                                                |
| 09D.6   | Executable plugin isolation and deeper repository inspection                                        | Partial; sandboxed code steps, known-vulnerability check of direct packages, pattern search of up to 30 source files (not an audit)                  |
| 09D.7   | External n8n verification and semantic discovery; PR #27 adds JSON OpenAPI import                   | Partial                                                                                                                                              |
| 09D.8   | Rich artifact formats                                                                               | Partial; Markdown and CSV preview, Word, Excel and slide export, PDF through the print window; bounded text import; binary Office/PDF import pending |
| 09D.9   | Continuous consent-based visual demonstrations                                                      | Partial; change-based screen stills, no click capture, not tried on a real screen                                                                    |
| 09D.10  | Dedicated UX, accessibility and device verification                                                 | Partial; Skills page, simulated phones only                                                                                                          |
| 09E     | Security, load and live production certification                                                    | Local checks only: load and bad-input probe; live certification pending                                                                              |

Retain the existing entitlement architecture and PostgreSQL execution engine. Do not install unreviewed code, bypass authorization or claim live integration without evidence.

## 09D.2 — Hermes remote profile

The existing actions queue and encrypted connection vault now support a dedicated Hermes HTTPS origin with fixed capabilities, start, status, stop and cancel operations. All are disabled until enabled by the owner. Writes are destructive-risk actions requiring exact approval. Start is blocked unless the server operator sets both TRINITY_HERMES_WORKSPACE_ID and TRINITY_HERMES_START_ENDPOINT and matches the configured destination. The operator must commission a dedicated isolated Hermes profile with limited tools and a hard provider budget before enabling it.

A submitted action stores a remote run ID and admission evidence, not proof of remote completion. Status and control are separate actions. Local cancellation/stop cannot guarantee cancellation of a remote run already admitted; use remote stop or cancel and verify status. No automatic cross-provider spending, background polling, remote quota settlement or live provider provisioning is included. No new database schema is needed.

## 09D.3–09D.4 — skill assurance and private memory

- Derived typed input/output contracts and bounded synthetic graph regressions (no remote tools or billable model calls); owner examples remain versioned and validated. Inferred paths are reported, not silently declared required.
- Model-generated improvements cannot alter graph topology, protected ancestors, action destinations, approvals, delegated workflows, provenance, triggers or token ceilings. Saving an improvement rechecks the current base version and saved tests. Explicit rollback creates a new immutable version and uses the same safety gate; existing pinned automations do not change.
- Skill-private notes use a separate tenant-scoped table and require owner consent, bounded retention by count, explicit skill reference and active skill membership. No notes enter shared memory or global retrieval automatically. The Contabo schema change must be applied under the deployment procedure; no production migration is run here.
- Repeat-success suggestions use actual published completed runs and require explicit review/save. Benchmarking uses workflow-level run success, latency and token data alongside settled model journal costs; attribution is whole workflow, not causal model accuracy. Unknown model prices remain unknown. No paid benchmark calls or model switching are enabled.
- Remaining: controlled live benchmark datasets with ground truth and owner-authorized budgets, finer-grained per-node attribution, and full production commissioning.

## Controlled model benchmarks and declarative package inspection

The pinned AI-step benchmark takes at most three models and three exact-answer fixtures; a preview binds model prices, token bounds, version and request identifier to the owner's explicit confirmation. Each admitted call goes through the existing budgeted gateway; no tool, memory search, provider fallback or automatic purchase. The durable journal prevents automatic resubmission after uncertainty. Costs are calculated from configured prices and returned verified usage, not an invoice. Accuracy means exact-answer agreement on the supplied dataset, not general model quality.

The package inspector presents exact steps, destinations, dependencies, approvals, memory and model limits before installation; confirmation is bound to the reviewed package and workspace, not just tool names. Packages are data. The one executable part is a `code` step: it is shown in the inspection, must be declared as `code.run`, and runs only in the WebAssembly sandbox (no network or files; memory and time limits). Native device control and rich interactive artifact execution remain pending.

## Local security and load check, 2026-12-29

- Read load on a local copy with one tenant and little data: 500 requests per route, 20 at a time, no failures, 95th percentile 6 to 83 ms. This says nothing about the production server.
- 936 malformed requests over 79 routes. Bad bodies were reported as server faults and unexpected failures left no log; both are fixed. The remaining 503 answers are services that are not configured.
- Known and left: a denial-of-service advisory in `parse5`, used only by the test environment.
- Sign-in mail to unknown addresses now has an hourly ceiling.
- Not covered: penetration testing, the deployed proxy.

## Customer-first workspace — 09D.10 continuation

- Real purchase-email and existing-code access now appear on the welcome screen, independent of the optional demonstration. Responses do not assert that an email was sent or that an account exists. The backend still decides session and license eligibility.
- The live Actions page has seven deep-linkable sections: overview, assistant, tasks and approvals, apps and providers, automations, memory and artifacts, and safety and budget. Live home and Connections link into these sections. Demonstration actions are not shown on an authenticated Actions page.
- Pause and sign-out remain visible across the live sections; sessions and support live under safety (or the inactive workspace). Voice capture is stopped when leaving its mounted panel. Existing backend approval, spending and entitlement checks are unchanged.
- Added automated regressions for allowed navigation, translated labels, invalid email, real access request and code consumption, and rejected code. Live email delivery, customer purchase-to-activation, visual mobile accessibility and native-device certification require commissioning; no production calls or migration are included.

## 09D.8 — bounded local document import

The Documents panel accepts only .md, .txt, .csv and .json files of at most 100 KB, decoding UTF-8 strictly and checking JSON and interactive-artifact structure. A local excerpt is shown first; the owner may replace the draft and separately save a version through the existing workspace-scoped API. No external model, HTML execution, decompression, provider transfer or automatic upload. Office and PDF import, and richer document round-trip fidelity, remain pending.

## 09D.9 — Bounded visual demonstration and explicit image consent

A customer may use automatic stills on screen changes or request each still manually while sharing an explicitly chosen screen. The browser capture ends after two minutes or the remaining four-image limit; stop, track end, workspace navigation and disabling the demonstration release the stream. No audio, video, hidden click logging, or OS input is captured. Stills are resized and remain in local component state. Image files are limited to supported types and 10 MB each. The owner must stop recording, review or discard the stills and explicitly consent before a draft request includes them; any change to stills resets consent, and switching off demonstration clears the frames. The existing draft model, approval and spending policies are unchanged. No native computer or phone control is implemented by this work; actual browser/device testing remains necessary.
