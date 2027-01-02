# JARVIS dedicated Contabo commissioning

**Status: not production-certified.** This runbook is a checklist, not evidence that any step has run.

## Gate 1 — access and non-destructive infrastructure

- Owner authorizes the dedicated VPS access method, project directory, database/network and public HTTPS origin. Use an authorized SSH session or administrator-managed deployment; do not send keys/passwords into chat.
- Inspect existing Docker projects, listening ports, disk space, database volume, and backups without making changes. Keep other Trinity products isolated.
- Confirm an encrypted backup and exercise restoration into a disposable database; record the release commit and restore result. Never delete the existing database volume.
- Get separate approval for the exact hosted schema files and deployment window. Review database changes and rollback with the owner; apply only the reviewed idempotent schema scripts, not the initial database creation script.
- Validate compose config, rebuild in the approved environment, deploy to the dedicated loopback port and check HTTPS reverse proxy. Do not expose PostgreSQL or enable paid services.

## Gate 2 — machine-readable readiness (no live provider requests)

Run in the dedicated project directory after approval:

```sh
docker compose run --rm api bun backend/contabo/preflight.ts --json
```

Store the resulting commissioning/1 report alongside the deployed Git commit. It contains status booleans and names only. A passing result means ready for smoke tests, **not** live certification.

## Gate 3 — authorized smoke tests

- Account: use an approved test email, verify invite/link, session lifetime, license and tenant isolation, revoke a session and verify access is gone.
- AI: connect a customer-owned provider through its UI only after approval. Verify model list and budget ceiling; run one explicitly approved bounded request, confirm meter/receipt and failure response. No automated top-up or paid benchmark.
- Billing: test-mode checkout only, confirm entitlement, refund and duplicate events. No live GHL products, Stripe charges or subscriptions.
- Search: test personal/business separation, related English/Spanish matching, explicit shared artifact content, archive/delete and no external model requests.
- Skills: review a curated starter kit, install without running it, confirm permissions, then run a disposable fixture only after authorizing its budget. Verify pause and package disable stop future execution.

## Gate 4 — physical acceptance evidence

For every test below record UTC date, tester, actual hardware, OS/browser version, build commit, pass/fail/not-run, and non-sensitive evidence. Browser emulation is not a physical test.

| Test                                       | Android         | iPhone          | Desktop         |
| ------------------------------------------ | --------------- | --------------- | --------------- |
| Install / launch and HTTPS                 | NOT RUN         | NOT RUN         | NOT RUN         |
| Sign in and cross-device conversation sync | NOT RUN         | NOT RUN         | NOT RUN         |
| Scope separation, search and deletion      | NOT RUN         | NOT RUN         | NOT RUN         |
| Voice, microphone and camera permission    | NOT RUN         | NOT RUN         | NOT RUN         |
| Artifact preview, edit and export          | NOT RUN         | NOT RUN         | NOT RUN         |
| Notifications background and foreground    | NOT RUN         | NOT RUN         | NOT RUN         |
| Visual capture consent and immediate stop  | NOT RUN         | NOT RUN         | NOT RUN         |
| Session revocation and emergency pause     | NOT RUN         | NOT RUN         | NOT RUN         |
| Native OS control                          | NOT IMPLEMENTED | NOT IMPLEMENTED | NOT IMPLEMENTED |

No native device companion should dispatch commands until pairing, per-device consent, authenticated capabilities, revocation, approval enforcement and bounded evidence handling are implemented and tested. A device session does not grant remote-control authority.

## Model-price gate

Preflight requires an operator-reviewed price entry for each configured gateway and BYOK model. Missing or invalid entries fail the readiness gate rather than reporting that the environment is commissioned. The price file is configuration, not live billing evidence. Keep test-credit packing disabled until approved; no provider request is made by this check.

## Provider metadata verification

After an approved encrypted backup and schema review, apply the updated idempotent `connections-schema.sql` before deploying the API. The customer can explicitly request a model-metadata check for one of their configured models. It makes an authenticated GET to the fixed official provider endpoint, no prompt or inference, and is throttled per connection. A successful result means metadata access only; it does not certify inference, billing, balance, accuracy or permissions for generation. A real bounded inference smoke test still requires separate authorization.

## Phase 10–11 device companion and knowledge graph

After a separately authorized backup and migration review, apply `backend/contabo/companion-schema.sql` after `guardian-schema.sql` and before deploying the new API. New installations apply it via the existing init script. Preflight verifies both the tables and forced tenant policies. See [Phase 10–11 guide](PHASE-10-11.md) for explicit device qualification steps. Do not treat companion pairing as blanket remote-control permission or a physical certification.
