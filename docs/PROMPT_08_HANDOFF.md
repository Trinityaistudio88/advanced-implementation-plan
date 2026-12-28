# Handoff to Prompt 08

Reuse, do not duplicate: `gateway.complete` for model calls, `mission-engine.transition` for status changes, `src/domain/entitlements.ts` for gating, `callApi` in the browser, the adapter in `src/integrations/live` for screens.

External tools need: an explicit permission and approval per action, idempotency keys, evidence of the outcome, and a specialist `requiredTools` entry. Today `requiredTools` is always empty and every external action is only drafted.
