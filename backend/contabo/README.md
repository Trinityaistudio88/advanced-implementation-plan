# TRINITY ONE — isolated product backend

This is a new GHL-sold digital-product service. It does not reuse any prior Trinity app, database, identity, repo, deployment or customer data. The owner specifically authorized Contabo in place of Lovable-managed storage. Lovable remains frontend-only; this is not a Lovable migration.

## Deployment gates

- Confirm VPS access and capacity, choose a dedicated path and an unused loopback port. Never replace existing services, Docker projects, networks, volumes or reverse proxy settings.
- Copy .env.example to .env locally on the server, supply two distinct random database passwords, authorized HTTPS delivery configuration, and test-only Stripe credentials/mapped price IDs. Do not commit secrets.
- From this directory: docker compose config --quiet; docker compose up -d --build. The new database has its own named volume and private network. The API binds to 127.0.0.1:8185, not to a public interface. Configure HTTPS reverse proxy on a dedicated app origin only after checking the existing proxy. Do not expose PostgreSQL.
- This first schema is executed only on a new empty volume. Existing databases are updated with `upgrade.sh` (below), after a backup. Never delete the volume to apply updates.
- Verify /health, explicit unconfigured auth/checkout failure, and the PostgreSQL RLS test. Run sandbox checkout through every SKU path, refund, and negative cross-tenant tests before enablement. Stripe live keys are deliberately refused.
- Current implementation includes email challenge + one-time session, one workspace, server-controlled test checkout, signed webhook fulfillment, refund reconciliation and elementary private memory with explicit consent. Frontend must be adapted to these API routes via same-origin reverse proxy; there is no claim that GHL delivery, real Stripe checkout, or AI gateway is commissioned. Prompt 05 router domain remains separate until an authorized inference gateway + durable reservation ledger are integrated.
- The checkout failure recovery and cancellation path needs a reconciliation worker before accepting payments: a failed external checkout creation leaves a pending order locked (fail-closed); do not manually clear without confirming processor status.
- Do not deploy until this branch's integration tests pass and an owner-approved public domain/delivery and sandbox config are supplied.

## Push notifications (optional)

Run `docker compose run --rm api bun backend/contabo/push-keys.ts` once, copy the three lines into
`.env`, set `TRINITY_PUSH_SUBJECT` to a contact address you read, and restart. Keep the private key
secret. Replacing the keys means every device has to turn notifications on again.

## Updating an existing server

Run these from this directory, after backing up (see RECOVERY.md):

```sh
git pull
docker compose up -d --force-recreate --wait database
docker compose exec -T database sh /opt/trinity-one/upgrade.sh
docker compose up -d --build --wait
docker compose exec -T api bun backend/contabo/preflight.ts
```

The database container is recreated so it sees the new files; its data volume is kept. `upgrade.sh`
applies every schema file that `init.sh` lists, except the first one, and can be run again safely.
Stop if any step fails.

After the change to device-bound sessions, push devices registered earlier stay quiet until their
owner opens the app while signed in. Lock-screen messages show a count, never titles.

## Sign-in links

Each address can hold three links at a time. Requests for addresses without an account also share
`TRINITY_NEW_SIGNINS_PER_HOUR` (default 30), so strangers cannot run up mail costs. When the ceiling
is reached they get the same answer and no mail. Invitations sent after a purchase are not limited.

## Model-cost commissioning

Enter operator-reviewed USD-per-million-token prices in `TRINITY_MODEL_PRICES_JSON` using exact gateway IDs and `byok/provider/model` for customer-owned models. Compose forwards this JSON only to the API and inference mission worker. A configured model with a missing or invalid rate is reported as a required preflight failure; it is never assumed free to satisfy a monetary ceiling. Explicit zero rates are allowed only when the operator verified that cost. This change does not enable a provider, alter a budget, initiate inference or add paid credits.
