# Prompt 05 — TRINITY Intelligence Router commissioning

This branch adds a deterministic routing, reservation and metering core and fixture-based tests. It is not connected to live providers, does not claim AI subscription entitlement, and does not grant purchased credits.

## Authorized wiring

- Existing provider connection screen remains demonstration-only until a production adapter is installed.
- Use the Lovable authorized gateway/connector for OpenAI, Anthropic and Google; provider connection identity must be authenticated and verified on the server. If a provider offers an official authorization for a specific third-party integration, enable only the scopes permitted by that provider. Consumer subscription access is not assumed interchangeable with API access.
- Never collect provider passwords, session cookies, browser tokens, or automate personal web accounts as an undocumented inference API.
- Store restricted provider secrets on the server through the project secrets vault. Store only connection metadata in tenant-owned rows. Validate actual available model IDs and capabilities against the authenticated provider/gateway.
- Contabo-hosted inference can be registered as a private authorized gateway connection. Use authenticated transport and service health checks; no inference endpoint is exposed to the public. Validate model licenses, resource limits and actual unit cost before marketing it as free.
- Managed usage and self-hosted inference must be subject to server-side spending policies; each workspace has its own balance, limits, immutable usage ledger and idempotent reservations. Do not debit another tenant or silently migrate a job to another customer's key.
- A confirmed nonexecution permits a fallback with a fresh reservation. An ambiguous timeout requires reconciliation, not blind retries. Provider usage must be measured from trusted gateway responses. Never release reserved funds unless no execution/charge is confirmed.

## Proposed managed credit pack

$69 for 625,000,000 reference units (625,000,000,000 milliunits). Weights are references, not provider currency prices. For example, an uncached multiplier of 8 would allow 78,125,000 equal-weight raw tokens if all input and output weights were 8; 0.001 would nominally allow 625 billion equal-weight tokens. Actual use differs by output/cache coefficients, rate limits and model availability. No unlimited usage claim or cost savings guarantee without actual supplier cost and configuration. Add the pack SKU to the commercial catalog only after verified economics, test processor mapping, and a transactionally idempotent credit grant/refund implementation.

## Release gates

1. Existing Phase 01–04 build and payment-to-license certification.
2. Create managed tables, RLS and transaction RPCs via Lovable. Existing repository rules prohibit manual edits to generated migrations. Atomic reserve/settle/release/review must enforce session, license, connection ownership, request id, concurrency and limits in the database.
3. Implement live authorized gateway adapter and durable configuration ingestion. Connect one test provider at a time; actual available model listing, single authorized inference, measured usage reconciliation, revocation and model selection. Do not expose secrets to browser.
4. Test concurrent spending, overspending attempts, duplicate requests, unavailable provider, retry, unknown usage, cache coefficients, refunded packs, cross-tenant access, expired authorization, and no secret leakage.
5. Wire UI through the existing service contracts and remove demo-only behavior for production. Keep live launch disabled until all gates pass.
