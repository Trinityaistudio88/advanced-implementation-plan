# Access keys: how a customer gets and loses access

1. The customer pays. The server grants a plan only after the payment processor confirms it.
2. For a sale reported by GHL (one-time or monthly), the server emails the app link (`/get`) and an
   access key through the delivery service.
3. The customer adds the app to the phone, opens it and types the key.
4. The server reads the plan from the account and unlocks that plan's features.

| Event                           | Effect                                                                     |
| ------------------------------- | -------------------------------------------------------------------------- |
| Upgrade                         | Same key; new features at the next load.                                   |
| Refund, dispute or lapsed month | Plan removed; features lock; the key signs no new device in.               |
| Fourth device                   | The device that entered the key longest ago is signed out.                 |
| Lost key                        | Email sign-in still works; `access-admin.ts send <email>` resends the key. |
| Leaked key                      | `access-admin.ts revoke <email>`, then `send` issues a new one.            |

A key signs a device in for 90 days, then it is typed again. Keys are stored only as hashes and are
derived from `TRINITY_ACCESS_KEY_SECRET`; anyone holding that secret and the database can rebuild them,
so keep it out of backups of the database.

## Plans

The feature table is `src/domain/entitlements.ts`; the server enforces it. Essential, Pro and Omni
each include everything in the plan before.

## To go live

- A server and domain running `backend/contabo` (`upgrade.sh` applies the schemas), with the
  app's `TRINITY_API_URL` pointing at it.
- `TRINITY_ACCESS_KEY_SECRET` (32+ random characters).
- The delivery service must handle `kind: "access_key"` with `email`, `accessKey`, `plan` and
  `installUrl`.
- Payments are test mode only. Live charging is not built or commissioned.

Operator commands: `docker compose run --rm api bun backend/contabo/access-admin.ts show|send|revoke <email>`, and `grant <email> essential|pro|omni` for your own or a
tester's account (no payment; it never changes an existing plan).

## What each plan gives (audited)

Each plan includes everything in the plan before. "Server" means the server refuses it to a lower
plan.

| Feature                                                            | Essential $19 | Pro $49     | Omni $99      |
| ------------------------------------------------------------------ | ------------- | ----------- | ------------- |
| Assistant chat, voice, connect your own AI                         | yes           | yes         | yes           |
| One-tap plays                                                      | everyday      | + business  | + business    |
| Advisor council (up to three advisors in one answer)               | no            | no          | yes           |
| Basic memory, personal workspace, basic integrations, read actions | yes           | yes         | yes           |
| Routines (personal)                                                | 3             | up to 25    | up to 25      |
| Business workspace                                                 | no            | yes         | yes           |
| Advanced memory, proactive insights, adaptive learning             | no            | yes         | yes           |
| Automation builder (workflows, runs a day)                         | no            | 10, 100     | 50, 500       |
| Write actions, team collaboration, expanded integrations           | no            | yes         | yes           |
| Actions a day, connections, watches                                | 10, 1, 0      | 50, 5, 5    | 200, 20, 20   |
| TRINITY AI tokens (monthly plan: each month; one-time: once)       | 500,000       | 2M          | 5M            |
| Model requests a day                                               | 50            | 200         | 600           |
| Ready-made skills (`src/domain/skills/library.ts`)                 | 9             | 18          | 24            |
| Your own SKILL.md files                                            | 3             | 20          | 100           |
| Skills per answer                                                  | 1             | 2           | 3             |
| Longest answer (tokens)                                            | 1,000         | 2,000       | 3,000         |
| Specialists, custom agents, teams, active missions                 | 1, 1, 0, 1    | 4, 10, 5, 3 | 8, 50, 25, 10 |
| AI model routing with fallback, advanced orchestration             | no            | no          | yes           |

### Listed for Omni but not built

These are in `NOT_YET_DELIVERED`, so customers are not told they have them: multi-business (the server
has one business scope), and business intelligence and expanded autonomy (screen only, no server
feature). Decide whether to
build them or to stop selling them.

### After a downgrade

Only what the new plan allows keeps working: the oldest routines, connections and page watches up to
the new limits, and a drafted mission larger than the plan cannot be started. Nothing is deleted. A
mission already approved before the downgrade finishes.

## What each purchase does to the key

One workspace has one key. A purchase changes what the key opens, never which key it is.

| Bought (SKU)                                           | Price         | Effect                                            | Email sent                                        |
| ------------------------------------------------------ | ------------- | ------------------------------------------------- | ------------------------------------------------- |
| `TRI-ESSENTIAL`, `TRI-PRO`, `TRI-OMNI`                 | $19, $49, $99 | Account and key created                           | Link and key                                      |
| `TRI-UP-ESS-PRO`, `TRI-UP-ESS-OMNI`, `TRI-UP-PRO-OMNI` | $30, $80, $50 | Same key opens the higher plan                    | Same key, new plan                                |
| `TRI-TOKENS-S`, `TRI-TOKENS-M`, `TRI-CREDIT-69`        | $9, $29, $69  | 1M, 4M, 12M tokens added                          | One-time plans: same key again. Subscribers: none |
| Monthly subscription (three prices)                    | $19, $49, $99 | Key created; tokens refill each month             | Link and key                                      |
| Refund, dispute or lapsed subscription                 |               | Plan and tokens stop; key says access is inactive | None                                              |

## Selling TRINITY AI tokens

- `TRINITY_MANAGED_AI=true` meters the server's own model. Without it the model is unmetered, for a
  personal install.
- The plan's allowance is used first, then bought tokens. Each request must fit in what is left
  (up to about 27,000 tokens are set aside while it runs, and the unused part is returned).
- A customer who connects their own AI provider uses no tokens; the provider bills them.
- `TRINITY_STORE_URL` is your upgrade and top-up page. The app links to it and shows no prices.
- Your model's cost decides whether these amounts make money. They are in
  `src/domain/ai-tokens.ts`. At $69 for 12M tokens you break even at $5.75 per million.

## Selling by hand

Use this when you take payment with your own link (for example a GoHighLevel payment link). Run on
the server, from `/opt/trinity-one/backend/contabo`:

```sh
admin="docker compose run --rm api bun backend/contabo/access-admin.ts"
$admin sell buyer@example.com pro        # creates the plan and prints the message to send
$admin upgrade buyer@example.com omni    # same key, higher plan
$admin end buyer@example.com             # after you refund them
```

`upgrade` and `end` refuse any account that has a processor-verified payment.
