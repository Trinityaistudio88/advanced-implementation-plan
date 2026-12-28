# TRINITY ONE — phase 01–04 commissioning gates

This branch adds tested-in-source domain rules, not a commissioned backend. The Lovable project currently reports a failed preview build and exhausted credits. No live checkout, customer emails, provider credentials or production migrations are enabled by this branch.

## Implementation order

1. Restore preview build and complete Phase 2 A–J browser matrix, translations, keyboard/reduced-motion/light mode, physical iOS/Android install.
2. Lovable-managed database: users, licensed workspace, memberships, scopes, device sessions, immutable checkout orders/line snapshots, payment events, payment identities, license grants, activation token hashes, entitlements, transactional outbox, audit; add RLS and server-side authorization. Enforce unique provider/payment and event IDs and a single primary licensed workspace per customer. Do not store raw tokens or real customer data in browser storage.
3. Authenticated payment flow: canonical catalog in pricing.ts; server recalculates quote and verifies mapped processor price IDs, payment status/account/currency/amount; signed raw-body webhook, durable event dedupe, atomic order update and projection. Use projectFulfillment only with authoritative snapshots, replace grants transactionally under workspace lock. Verify all external event status with the processor; neither GHL nor the browser is proof of payment. Tax/discount policy needs explicit processor mapping before accepting non-canonical totals. Partial refunds/disputes require reconciliation. Keep affected access suspended while reviewed.
4. License activation: short-lived cryptographically random single-use invitation bound to verified user and workspace; store hash, atomically consume, rotate/revoke sessions on refund or compromise, no reuse across workspaces. GHL delivery link points to sign-in/activation; the browser/PWA itself is not secret and no customer receives backend code.
5. Personal Brain: durable scoped memory, goals, feedback, conversations, consent, suggestion queues and audit. Use eligibleMemory and authorizeRecord only on server-resolved membership and scoped rows. Enforce RLS independently. Review/expiry, export/deletion and revocation propagate to indexes/caches/outbox. Sensitive records never enter ordinary retrieval. Use existing domain rules for approvals, bounded retries, emergency pause, and tier gates.
6. Refactor demo-only contracts to explicit asynchronous production ports, reusing screens. Configure real GHL test products/workflows with the 7 SKU identifiers, verified Stripe test checkout and refund; outbox for delivery/reconciliation, failed deliveries retry with bounded backoff and idempotency. Do not provision live products or charge without commissioning.

## Production gates

- Build, typecheck, lint, full regression tests; no skipped device/tenant scenarios.
- Browser cannot grant tier, read another tenant, change payment status, or issue activation.
- Duplicate and out-of-order webhook deliveries, invalid signatures, unknown SKU, replay, refund and dispute, expired session, wrong account/tenant, concurrency tested against managed database.
- Each GHL sale/upsell maps to a processor order and entitlement; one verified receipt, recovery pathway and no duplicate activation.
- All personal data remains scoped; tests confirm deletion, export, pause, consent, archive and inaccessible cross-workspace records.
- Live deployment remains disabled until test payment-to-license and refund-to-revocation verified.

Phase 05 intelligence router and token economy are deliberately excluded.

## Purchases added after Phase 04

- Apply `backend/contabo/commerce-schema.sql` to an existing database (safe to re-run).
- Add `checkout.session.expired` and `checkout.session.async_payment_failed` to the Stripe test
  webhook so an unfinished checkout is released at once. Without them the next checkout attempt
  still releases it by asking Stripe.
- GHL sales: set `TRINITY_GHL_WEBHOOK_SECRET`, then have GHL POST to `/v1/webhooks/ghl`. A license
  is granted only after Stripe confirms the payment reference, amount, currency and buyer email.
- Reconciliation: `docker compose run --rm api bun backend/contabo/reconcile.ts`.
