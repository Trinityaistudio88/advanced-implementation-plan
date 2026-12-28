# TRINITY ONE — isolated product backend

This is a new GHL-sold digital-product service. It does not reuse any prior Trinity app, database, identity, repo, deployment or customer data. The owner specifically authorized Contabo in place of Lovable-managed storage. Lovable remains frontend-only; this is not a Lovable migration.

## Deployment gates

- Confirm VPS access and capacity, choose a dedicated path and an unused loopback port. Never replace existing services, Docker projects, networks, volumes or reverse proxy settings.
- Copy .env.example to .env locally on the server, supply two distinct random database passwords, authorized HTTPS delivery configuration, and test-only Stripe credentials/mapped price IDs. Do not commit secrets.
- From this directory: docker compose config --quiet; docker compose up -d --build. The new database has its own named volume and private network. The API binds to 127.0.0.1:8185, not to a public interface. Configure HTTPS reverse proxy on a dedicated app origin only after checking the existing proxy. Do not expose PostgreSQL.
- This first schema is executed only on a new empty volume. Future updates need versioned migrations, backups, rollbacks, health checks. Never delete the volume to apply updates.
- Verify /health, explicit unconfigured auth/checkout failure, and the PostgreSQL RLS test. Run sandbox checkout through every SKU path, refund, and negative cross-tenant tests before enablement. Stripe live keys are deliberately refused.
- Current implementation includes email challenge + one-time session, one workspace, server-controlled test checkout, signed webhook fulfillment, refund reconciliation and elementary private memory with explicit consent. Frontend must be adapted to these API routes via same-origin reverse proxy; there is no claim that GHL delivery, real Stripe checkout, or AI gateway is commissioned. Prompt 05 router domain remains separate until an authorized inference gateway + durable reservation ledger are integrated.
- The signed-in sandbox checkout can resume an existing open session, or reissue the same unidentified attempt within 23 hours using its immutable snapshot and idempotency key. Aged or ambiguous attempts remain locked (fail-closed); operator reconciliation and cancellation procedures are still required before accepting live payments. Do not manually clear without confirming processor status.
- Do not deploy until this branch's integration tests pass and an owner-approved public domain/delivery and sandbox config are supplied.

## Push notifications (optional)

Run `docker compose run --rm api bun backend/contabo/push-keys.ts` once, copy the three lines into
`.env`, set `TRINITY_PUSH_SUBJECT` to a contact address you read, and restart. Keep the private key
secret. Replacing the keys means every device has to turn notifications on again.

## Guardian schema upgrade

Back up and rehearse on a restored database before applying `guardian-schema.sql` after the existing schemas. It adds public session identifiers and binds new browser push subscriptions to the authenticating session. Old unbound subscriptions are not eligible for delivery; customers must enable them again. Remote revocation blocks new requests and removes session-bound push registrations, but in-flight work cannot be guaranteed reversible.
