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

- A server and domain running `backend/contabo` (`upgrade.sh` applies `access-schema.sql`), with the
  app's `TRINITY_API_URL` pointing at it.
- `TRINITY_ACCESS_KEY_SECRET` (32+ random characters).
- The delivery service must handle `kind: "access_key"` with `email`, `accessKey`, `plan` and
  `installUrl`.
- Payments are test mode only. Live charging is not built or commissioned.

Operator commands: `docker compose run --rm api bun backend/contabo/access-admin.ts show|send|revoke <email>`.
