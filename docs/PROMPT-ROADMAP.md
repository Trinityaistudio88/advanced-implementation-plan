# TRINITY ONE: evidence-based implementation register
Only this repository is in scope. No legacy Trinity resources or shared tenant data.
This branch is not a production certification. Demo features do not count as working integrations.

| Prompt | Repository state after this change | Required before release |
|---|---|---|
| 01–02 | Lovable mobile/desktop design and demo shell | Real-device UX and replace demo paths with live data |
| 03–04 | Isolated PostgreSQL, auth, test-only checkout, entitlement projection, consent memory | GHL delivery + sandbox upsell/refund verification, checkout reconciliation and live frontend activation |
| 05 | Actual dedicated self-hosted chat gateway, durable metering, atomic daily quota, replay protection; fails closed when unconfigured | Real gateway commissioning, customer-owned authorized provider APIs, secure credential vault, managed wallet and verified purchase grants, supplier pricing evidence |
| 06 | User-triggered browser speech output in live panel | Actual recording, transcription, authorized camera/document processing, voice conversations and device tests |
| 07 | Deterministic specialist assignment persisted with actions | LLM workforce, task delegation and independent outcome verification |
| 08 | Bounded command planning, approval, tenant-scoped task/goal/reminder creation, durable completion | Wider authorized external tools, independent evidence and safe cancellation |
| 09 | No live background execution; existing demo studio | Durable scheduled workflows, job leases, conditions, retry and templates |
| 10 | Real due-item readback in live panel | Background proactive planning, notification delivery, opt-in schedules |
| 11 | Durable outcome feedback endpoint, inference ambiguity held for review | Feedback-to-policy evaluation, recovery worker, versioned learning |
| 12 | Personal task, goal and reminder storage | Calendar, habits and scoped external connections |
| 13 | Business scope gated to Pro/Omni | Multiple independent business contexts, CRM/KPIs |
| 14 | Existing demo connections | OAuth and customer-owned credentials; no subscription session bypass |
| 15 | Existing entitlement projection | Purchase-backed skill installation and marketplace |
| 16–17 | Existing PWA/device UI; platform capabilities need real testing | Secure activation links, actual iOS/Android install/notification tests; no claim of unrestricted phone control |
| 18 | Server license/pause check, real emergency pause/resume and sign-out, RLS, authenticated session, audit events | Recovery, device session management, abuse mitigation; pause blocks new reservations/actions, does not cancel in-flight provider calls |
| 19–20 | Demo commercial/support experiences | Real GHL lifecycle, reconciled purchases, real support workflows |
| 21 | Docker and CI integration, additional idempotent schema scripts | Versioned upgrade and backup/restore test, performance, monitoring |
| 22 | Regression tests added; not a certificate | All CI green, independent threat review, end-to-end purchase/activation/refund, device testing and production acceptance |

## Configuration
Fresh isolated database: compose mounts the two additional schema files and init runs them. For an existing isolated database, back up first and run these SQL files in order with authorized schema-owner credentials; do not destroy or reset the volume.
The optional live inference gateway uses an operator-controlled HTTPS OpenAI-compatible chat completion URL, dedicated secret, approved single model and bounded daily limit (default 20, max 100). Only self-hosted inference is enabled; never point this at a paid endpoint without a real prepaid ledger. The browser never receives the gateway credential. The gateway must return actual usage; an uncertain failure does not automatically retry.
`TRINITY_INFERENCE_URL`, `TRINITY_INFERENCE_TOKEN`, `TRINITY_INFERENCE_MODEL`, `TRINITY_INFERENCE_DAILY_LIMIT`.
The live workspace sits in Actions and deliberately does not mingle with demo records. Requires same-origin API routing and active license.
