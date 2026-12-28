# TRINITY ONE: evidence-based implementation register
Only this repository is in scope. No legacy Trinity resources or shared tenant data.
This branch is not a production certification. Demo features do not count as working integrations.

| Prompt | Repository state after this change | Required before release |
|---|---|---|
| 01–02 | Lovable mobile/desktop design and demo shell | Real-device UX and replace demo paths with live data |
| 03–04 | Isolated PostgreSQL, auth, test-only checkout, entitlement projection, consent memory with live save/delete and explicit per-request retrieval | GHL delivery + sandbox upsell/refund verification, checkout reconciliation and live frontend activation |
| 05 | Actual dedicated self-hosted chat gateway with operator-approved model selection, durable metering, atomic daily quota, replay protection; fails closed when unconfigured | Real gateway commissioning, live customer-owned provider commissioning and supplier pricing evidence and approved live payment/inference commissioning (sandbox wallet and verified-order projection added) |
| 06 | User-triggered browser speech output and browser-dependent microphone dictation, bounded plain-text attachment context | Provider-grade audio transcription, camera/PDF processing, streaming voice conversations and device tests |
| 07 | Deterministic specialist assignment persisted with actions | LLM workforce, task delegation and independent outcome verification |
| 08 | Bounded command planning, approval, tenant-scoped task/goal/reminder creation, durable completion | Wider authorized external tools, independent evidence and safe cancellation |
| 09 | Durable internal routine worker, two approved templates, fixed cadence, transactional execution evidence and private inbox | General workflow graph, external side effects, durable leases/retry for network calls and expanded templates |
| 10 | Real due-item readback, one-time reminder delivery and approved recurring briefings in private inbox | Contextual opportunity detection, external push and quiet-hour controls |
| 11 | Durable outcome feedback endpoint, inference ambiguity held for review | Feedback-to-policy evaluation, recovery worker, versioned learning |
| 12 | Personal task, goal and reminder storage | Calendar, habits and scoped external connections |
| 13 | Business scope gated to Pro/Omni | Multiple independent business contexts, CRM/KPIs |
| 14 | Customer-owned API key vault and fixed OpenAI, Anthropic and Gemini endpoints; demo for other providers | Live provider commissioning, OAuth for other services; no subscription session bypass |
| 15 | Existing entitlement projection | Purchase-backed skill installation and marketplace |
| 16–17 | Existing PWA/device UI; platform capabilities need real testing | Secure activation links, actual iOS/Android install/notification tests; no claim of unrestricted phone control |
| 18 | Server license/pause check, real emergency pause/resume and sign-out, RLS, authenticated session, audit events | Recovery, device session management, abuse mitigation; pause blocks new reservations/actions, does not cancel in-flight provider calls |
| 19–20 | Demo commercial/support experiences | Real GHL lifecycle, reconciled purchases, real support workflows |
| 21 | Docker API/worker and CI integration, additional idempotent schema scripts | Versioned upgrade and backup/restore test, performance, monitoring |
| 22 | Regression tests added; not a certificate | All CI green, independent threat review, end-to-end purchase/activation/refund, device testing and production acceptance |

## Configuration
Fresh isolated database: compose mounts the two additional schema files and init runs them. For an existing isolated database, back up first and run these SQL files in order with authorized schema-owner credentials; do not destroy or reset the volume.
The optional live inference gateway uses an operator-controlled HTTPS OpenAI-compatible chat completion URL, dedicated secret, approved model list (or single model) and bounded daily limit (default 20, max 100). Self-hosted and explicitly authorized customer-owned API inference are supported; never point the self-hosted endpoint at a paid service without a real prepaid ledger. The browser never receives the gateway credential. The gateway must return actual usage; an uncertain failure does not automatically retry.
`TRINITY_INFERENCE_URL`, `TRINITY_INFERENCE_TOKEN`, `TRINITY_INFERENCE_MODEL`, `TRINITY_INFERENCE_DAILY_LIMIT`.
The live workspace sits in Actions and deliberately does not mingle with demo records. Requires same-origin API routing and active license.

## Durable scheduler
The independent private-network worker processes approved reminders and two bounded recurring internal templates (24-hour or 168-hour UTC intervals). A workspace lock, RLS, unique source keys and a single database transaction make internal delivery atomic and replay-safe. Missed occurrences coalesce after downtime. No external push, provider spend or arbitrary tools are triggered. For existing databases apply automation-schema.sql with the authorized schema owner after backup. The UI requires same-origin routing; no hosting was provisioned.

Optional `TRINITY_INFERENCE_MODELS_JSON` is an operator-controlled JSON array of up to 20 model IDs at the same approved self-hosted endpoint. The customer may choose only a listed model. Personal memory can be selected explicitly for one inference request (up to five records and 10,000 characters); sensitive, foreign, deleted, paused and unconsented records fail closed. No automated model training or unrestricted memory retrieval is enabled.

## Prepaid credits (sandbox only)
The proposed $69 SKU grants 625M reference units (625 billion integer milliunits) per eligible verified paid order. Purchases may repeat; the fulfillment projection rejects missing license, duplicate payment identity, mismatched price and refunded/disputed orders. The credit balance is derived from the verified order journal and managed inference journal; workspace locking prevents concurrent overspend. Refunds preserve historical consumption and expose a shortfall, blocking further managed reservations. No client can issue credits. `TRINITY_CREDIT_PACK_TEST_ENABLED=true` enables only the existing Stripe test checkout path with a mapped test price for `TRI-CREDIT-69`. Production managed inference stays disabled; tests invoke the reservation port with synthetic inference only. Apply credit-schema.sql after the existing intelligence schema when upgrading an existing isolated database. No live payment, provider spend, or marketing claim is authorized by this change.

## Customer-owned AI connections
`TRINITY_BYOK_VAULT_KEY` must be an independent 32-byte secret encoded as 64 hex characters. `TRINITY_BYOK_MODELS_JSON` is an operator-approved map of provider keys (openai, anthropic, google) to actual supported chat model IDs. Empty or invalid configuration disables new connections and routing. On an existing isolated database, apply connections-schema.sql after credit-schema.sql using the schema owner after backup. Keys are encrypted using AES-256-GCM with tenant/provider/version-bound authentication. Replacement and revocation invalidate future reservations; in-flight calls may finish. Preserve the vault key securely for backups; rotation requires reconnecting credentials or a planned re-encryption migration. The customer must authorize separate API billing and explicitly select a model. A saved key is not a verified connection; real usage requires successful provider response. Provider-owned charges are not deducted from Trinity's sandbox credit balance. Neither passwords nor subscription session tokens are supported. The fixed endpoints never accept arbitrary URLs, never redirect and never retry ambiguous failures. No live provider calls were performed by tests.

## Live voice and text attachments
The composer supports explicit user-initiated browser dictation on compatible secure-context browsers, with a typed fallback and English/Spanish selection. Browser speech services may process audio outside TRINITY. Dictation only edits the draft; it never automatically sends, runs commands or starts listening in the background. TXT, MD, CSV and JSON text files are read locally, bounded to 8,000 characters and sent as untrusted contextual text only when the customer submits a question. The server repeats validation and does not store the document in memory. None of these features claims PDF, camera, background microphone or full duplex voice support. Real-device verification remains required.
