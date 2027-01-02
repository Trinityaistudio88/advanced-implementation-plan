# JARVIS monthly launch contract — commissioning only

Owner-approved USD rates: Essential $19/month, Pro $49/month, Omni $99/month, Credits Expansion $69 one-time. Separate monthly SKUs avoid interpreting the current one-time checkout receipts as subscriptions. No provider product/price or checkout is created by this branch.

The existing Contabo commerce runtime is test-only and accepts one-time payment evidence; it does not establish a recurring license contract. The new offline mapping audit verifies exact metadata without accepting it as authenticated provider evidence or enabling checkout.

## Release gates

- Obtain authorized isolated test price mappings and verified provider receipts. Publish no live product. Do not use private executive JARVIS workspace or data for tests.
- Implement durable subscription identity, invoice and line-item verification, per-period paid entitlement, immutable payment/refund/dispute events and transactional idempotency. Derive customer, SKU, amount, currency and billing cadence from authenticated provider records; reject client-supplied price or tier.
- Keep legacy one-time receipt semantics independent. Renew only from verified paid invoices; a failed invoice never extends access. Define actual grace policy, cancellation at period end, proration and refunds with owner before turning on payment. Reconcile missing/out-of-order webhooks from provider state.
- Activate a unique customer's workspace transactionally after verified entitlement; repeat delivery without duplicate licenses. Credits are a one-time ledger addition with no duplicate grant and a defined refund policy; do not promise a fixed token quantity before costs are certified.
- Test checkout, renewal, cancellation, failure, duplicate and delayed events, refunds, disputes, access revocation and recovery against isolated database and payment sandbox. Obtain independent release approval before live mode, migrations or deployment.

The mapping module is a safe contract and regression test, not a recurring billing backend or production release.

## Portfolio intake
The root trinity.product.json is a candidate manifest pinned to the reviewed source snapshot. Its editions are checked against LAUNCH_CATALOG by regression test. It is not approval to publish, evidence of actual pricing IDs, or a subscription runtime. The separate private executive instance remains out of the commercial offer. The currently connected GHL catalog showed no matching named client JARVIS record; confirm intended sub-account and authorized test mappings before touching catalog or checkout.
