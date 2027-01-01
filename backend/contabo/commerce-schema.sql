-- Additive and safe to run again.
BEGIN;
ALTER TABLE checkout_orders DROP CONSTRAINT IF EXISTS checkout_orders_state_check;
ALTER TABLE checkout_orders ADD CONSTRAINT checkout_orders_state_check
  CHECK(state IN ('pending','expired','paid','refunded','disputed','partial_refund'));
-- What GHL reported. Operator data: it grants nothing and is never shown to tenants.
CREATE TABLE IF NOT EXISTS ghl_sales (
  event_id text PRIMARY KEY, email text NOT NULL, skus jsonb NOT NULL,
  payment_id text NOT NULL, outcome text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,UPDATE ON ghl_sales TO trinity_one_app;
-- Operator-only durable delivery queue. It holds order references, never email tokens.
CREATE TABLE IF NOT EXISTS activation_deliveries (
  order_id uuid PRIMARY KEY REFERENCES checkout_orders(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  next_at timestamptz NOT NULL DEFAULT now(),
  claim_id uuid, lease_until timestamptz,
  delivered_at timestamptz,
  CHECK ((state='sending')=(claim_id IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((state='sent')=(delivered_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS activation_delivery_due ON activation_deliveries(next_at) WHERE state IN ('pending','sending');
GRANT SELECT,INSERT,UPDATE ON activation_deliveries TO trinity_one_app;
-- NULL means the existing perpetual test ledger; recurring grants always have an expiry.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS license_expires_at timestamptz;
CREATE OR REPLACE FUNCTION effective_workspace_tier(plan text, expires_at timestamptz)
RETURNS text LANGUAGE sql STABLE AS $
  SELECT CASE WHEN expires_at IS NULL OR expires_at>statement_timestamp() THEN plan ELSE NULL END
$;
CREATE TABLE IF NOT EXISTS recurring_licenses (
  subscription_id text PRIMARY KEY,
  customer_id uuid NOT NULL, workspace_id uuid NOT NULL UNIQUE,
  stripe_customer_id text NOT NULL,
  invoice_id text, payment_id text UNIQUE,
  state text NOT NULL CHECK(state IN ('active','inactive')),
  next_check_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS recurring_due ON recurring_licenses(next_check_at);
GRANT SELECT,INSERT,UPDATE ON recurring_licenses TO trinity_one_app;
CREATE TABLE IF NOT EXISTS recurring_activation_deliveries (
  subscription_id text PRIMARY KEY REFERENCES recurring_licenses(subscription_id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  next_at timestamptz NOT NULL DEFAULT now(),
  claim_id uuid, lease_until timestamptz, delivered_at timestamptz,
  CHECK ((state='sending')=(claim_id IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((state='sent')=(delivered_at IS NOT NULL))
);
GRANT SELECT,INSERT,UPDATE ON recurring_activation_deliveries TO trinity_one_app;
COMMIT;
