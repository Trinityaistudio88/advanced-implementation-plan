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
COMMIT;
