# Production certification

**Verdict: NOT CERTIFIED.** The code is merged and passes its automated checks. Nothing has been
deployed by this work, and no live account, real payment or physical phone has been used.

Statuses: **VERIFIED**, **IMPLEMENTED — NOT LIVE VERIFIED**, **PARTIAL**, **BLOCKED**, **FAILED**,
**NOT IMPLEMENTED**.

## Summary

| Area                                     | Status                          | Why                                                         |
| ---------------------------------------- | ------------------------------- | ----------------------------------------------------------- |
| Camera, photo and PDF understanding      | IMPLEMENTED — NOT LIVE VERIFIED | Real model not asked about a picture                        |
| Voice conversation                       | IMPLEMENTED — NOT LIVE VERIFIED | Browser speech recognition, tested with a mocked microphone |
| Connections (incl. GoHighLevel, HubSpot) | IMPLEMENTED — NOT LIVE VERIFIED | No real accounts                                            |
| Licenses, packs, credits, GHL reconcile  | IMPLEMENTED — NOT LIVE VERIFIED | Stripe stand-in in tests; live keys are refused by design   |
| Onboarding, diagnosis, support           | IMPLEMENTED — NOT LIVE VERIFIED |                                                             |
| Phone installation and notifications     | PARTIAL                         | Simulated screens only                                      |
| Security review                          | PARTIAL                         | Internal review; no outside audit or penetration test       |
| Performance                              | PARTIAL                         | Local, one account, little data                             |
| Infrastructure commissioning             | BLOCKED                         | Needs the owner's server                                    |
| Real test purchases, every combination   | BLOCKED                         | Needs the owner's Stripe test account and server            |
| Device client (control of the phone)     | NOT IMPLEMENTED                 |                                                             |

## Simulated phone pass

Signed in against the real API and a local database, iPhone 13 and Pixel 7 emulation in Chrome
(not Safari or WebKit): 23 screens loaded with no page error, no failed `/v1` call and no
horizontal overflow. axe-core (WCAG 2.2 AA) found one unlabeled button on the home screen for
signed-in users; it is fixed. Chrome reported no manifest error and no installability error other
than the one caused by the private test window.

## Performance

`bun backend/contabo/loadtest.ts`, 500 requests per route, 20 at a time, 2 CPU cores, PostgreSQL 16:
all returned 200. Slowest route `/v1/command`: median 20 ms, 95th percentile 46 ms. This says
nothing about a filled database, many accounts, model latency or the public network.

## Security review

Fixed:

- The web address dropped the GitHub and GoHighLevel authentication headers, so those webhooks
  would have been rejected if sent there.
- App pages had no `nosniff` or referrer policy.
- Four dependency advisories in build and test tools, updated within their ranges.

Checked: tenant isolation tests (forced row-level security), signed webhooks, 256 KiB request cap,
same-origin check on changes, `HttpOnly; Secure; SameSite=Strict` session cookie, sign-in email
limit per address, no key pattern or `.env` file in the repository.

Open:

| Risk                                                                  | What to do                                           |
| --------------------------------------------------------------------- | ---------------------------------------------------- |
| Sign-in requests are limited per address, not per caller              | Add a rate limit for `/v1/auth/request` at the proxy |
| No Content-Security-Policy and no frame restriction (builder preview) | Add at the host once the final domain is fixed       |
| One dependency advisory remains (`bun audit`)                         | Needs a major upgrade of a build tool                |
| No outside security audit                                             | Commission one before selling widely                 |

## What only you can do

### 1. Commission the server

1. Back up (`backend/contabo/backup.sh`, see `RECOVERY.md`) and restore that backup once somewhere else.
2. Apply `intelligence`, `automation`, `actions`, `studio` and `commerce` schema files.
3. Set the settings in `backend/contabo/.env.example`, then `docker compose up -d --build`.
4. `docker compose run --rm api bun backend/contabo/preflight.ts` until nothing says MISSING.
5. Point an uptime monitor at `/health/workers`. Publish the web app in Lovable.
6. Run `loadtest.ts` against the server.

### 2. Test purchases (Stripe test mode, card 4242 4242 4242 4242)

Use a new email for each starting plan. After every purchase, check the plan on `/license`.

| Starting plan | Buy                                                    |
| ------------- | ------------------------------------------------------ |
| None          | Essential, Pro, Omni; each with and without QuickStart |
| Essential     | Pro, Omni, QuickStart; each upgrade with QuickStart    |
| Pro           | Omni, QuickStart, Omni with QuickStart                 |
| Omni          | QuickStart                                             |
| Any plan      | Each AI credit pack offered                            |

Also: cancel one checkout, refund one plan and one pack (access must be removed), send one
GoHighLevel sale, then run `reconcile.ts` and confirm nothing is left unmatched. The automated test
covers every combination, including the 31 that must be refused.

### 3. Phones (one current iPhone, one current Android)

| Check                                                   | iPhone | Android |
| ------------------------------------------------------- | ------ | ------- |
| Install from `/install`, opens without browser bars     |        |         |
| Sign in from the email link                             |        |         |
| Turn on notifications (iPhone: from the installed app)  |        |         |
| Notification arrives with the app closed, opens the app |        |         |
| Take a photo and ask about it                           |        |         |
| Attach a PDF and ask about it                           |        |         |
| Hold a spoken conversation; stop it                     |        |         |
| Approve a pending action                                |        |         |
| Emergency stop                                          |        |         |
| Lose the network, reopen: an error, not stale data      |        |         |
| VoiceOver / TalkBack reads the main screen              |        |         |

### Live workspace and daily briefing wiring

- Personal and business workspace routes and Today use the same authenticated, scoped operations board, with server-confirmed creation, title/deadline editing, completion and reopening. Creation retains the bounded plan/decision approval flow; approved plan history is unchanged by item edits.
- `/v1/operations?scope=personal|business` filters server-side; `/v1/operations/update` validates the shared patch contract, locks the workspace and item, rechecks tier and pause, applies tenant/workspace/scope predicates, and records an audit event.
- Only the latest 100 items are shown; reminders are stored deadlines, not confirmed push delivery. Other categories, multiple business profiles, archive/delete and production commissioning remain outside this change. No schema changes or live billing operations are required.
- Regression coverage includes contract validation, scope predicates, pause/tier denial, missing items and reminder date integrity. Handler tests use a mocked SQL boundary, plus the isolated PostgreSQL runtime test exercises scoped lists, durable edits, reopening, immutable approved plans, and cross-tenant denial. Real deployed database and device verification remain commissioning gates.

### Live notification center and scoped activity

- The Notifications route now reads the authenticated scoped inbox, with real unread totals, released notice read/mark-all, quiet-hours hold counts, server delivery preferences, push opt-in and links to the existing approval interface. The shell badge polls only the active context; it clears on pause, refusal or context change.
- `/v1/automation/inbox`, `/inbox/count`, `/inbox/read`, `/inbox/read-all` and `/activity` (under `/v1/automation`) enforce tenant/customer, workspace, context, tier and pause. Bulk read excludes quiet-held notices; no external action is authorized by reading. Delivery settings remain account-wide.
- Activity projects scoped approved/pending/rejected plans, currently completed items and internal routine executions; it is not a complete audit log. Workflow/external-action evidence remains in Actions. Lists are bounded to 100 records; unread totals count all released unread notices. Actual push/email delivery still requires configured infrastructure and device tests.
- Isolated PostgreSQL coverage verifies tenant and context isolation, quiet-hour holds, read-all idempotency, tier/pause denial and actual activity. No migration or changes to live credentials, billing or spending.

### Live security and usage settings

- The Health and Privacy routes now use real diagnostics, workspace budget controls, active-session revocation, confirmed emergency pause and navigation to real memory, approval and connection screens rather than demo policy switches. Full account export/deletion are not implemented here.
- Pause is acknowledged by the authenticated API before updating the visible state; simultaneous toggles are refused. In-flight external actions are not represented as guaranteed cancelled.
- Budget forms reject malformed amounts instead of serializing them as unlimited, require confirmation to raise/remove a finite ceiling, and submit expected limits to reject stale overwrites. Older clients omitting monetary fields preserve existing ceilings under the workspace lock. Tests cover legacy updates, stale requests, numeric validation and pause acknowledgements. No customer limits, production infrastructure or spending were changed.

## Persistent conversation and search readiness

- Text-only account history uses tenant RLS and personal/business segregation. History is retrieved on sign-in and when opening the history panel; model context is bounded to four completed turns. No browser persistence of customer conversations.
- Limits: 100 saved conversations per workspace and 100 turns per conversation; explicit deletion cascades to turns. Safety commands and attachments are not saved; no automatic retry of uncertain provider calls.
- Search is literal case-insensitive matching across conversation titles/text, tasks, notification titles and opted-in non-sensitive shared personal memory. The separately selected shared-workspace search indexes artifact, skill, workflow, plugin and objective names. No external search or embeddings, and no credit usage.
- Apply the updated idempotent Contabo studio-schema.sql in a backed-up, approved stage before deploying the API and UI. Existing database volumes do not re-run initialization. Verify on two actual signed-in devices, scope switches, deletion, paused workspace, model limits and session revocation. Production and physical-device certification remain unverified until witnessed tests are recorded. No hosted database migration or provider charge is implied by repository CI.

### Remaining launch acceptance matrix

| Capability             | Repository evidence                                                                       | Required live acceptance                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Cross-device chat      | Durable tenant-scoped text turns, regression fixtures                                     | Open same account on actual phone and desktop; send, reopen, delete, verify sync and isolation after re-authentication              |
| Search                 | Tenant-scoped literal matches and explicit shared-tool search                             | Verify private data is absent across accounts, scope switches and downgraded tiers                                                  |
| Skill assurance        | Skill tests, memory, version/rollback and benchmark paths (PRs #31–32)                    | Run real approved model benchmark against customer-defined fixtures, record cost, speed and accuracy; verify rollback               |
| Plugins                | Publisher trust, dependency checks, selective MCP import (PRs #33, #46–47)                | Connect only customer-authorized providers; test revocation and fail-closed execution                                               |
| Visual control         | Manual demonstration capture and screenshot consent (PR #48); governed browser operations | Physical device native OS control is not certified; test capture permissions and explicit action approvals on each supported device |
| Artifacts              | Safe preview, edit/apply and office export (PRs #35, #39, #42, #45)                       | Test real download/share/edit on physical iOS, Android and desktop                                                                  |
| Infrastructure         | Encrypted backup/restore and isolated PostgreSQL CI                                       | Owner-approved dedicated Contabo deployment; verify preflight, health, backup restore, no real charges                              |
| Physical certification | Browser emulation is not physical certification                                           | Record actual OS/browser versions, test case, result, date, and reviewer for all device checks above                                |

The preflight checks the two conversation tables and forced row-level security. It reports readiness only; it does not deploy, configure accounts, alter production data or certify a physical device.

### Artifact cross-device consistency and device readiness

- The live artifact editor pins the opened document ID and latest version (or explicitly expects an unused name for a new file). Save/archive preconditions run under the existing workspace lock; stale changes return a conflict, never silently write over a newer version. Project-only edits also advance the version. Existing automation/legacy callers may omit the precondition and still append immutable versions. There is no multi-user real-time collaboration.
- A conflict keeps the current unsaved draft in memory. Customers can export it, rename it to a new copy, or view the latest server version and explicitly choose the next revision. Opening another document while the draft is dirty requires confirmation.
- Install and Devices shows actual authenticated sessions and revocation on live accounts; the demonstration remains separate. A local device report checks browser API presence, but does not request permission, transmit diagnostic information, verify hardware, or grant native-control authorization.
- Actual phone/desktop device tests and native companion pairing are still required. No production deployment, migrations, provider connections or spending were performed by this repository change.

### Provider metadata check

A customer-owned, saved API key may be checked through an explicitly consented model-metadata GET. Only configured models and fixed official provider endpoints are accepted; there is no generation, redirect, automatic retry, or raw provider response exposure. Status is durable, scoped to the credential version, and reset on rotation/revocation. A per-connection minute cooldown applies. Metadata access alone is not successful inference or billing certification. Existing volumes need the updated connections schema before rollout.
