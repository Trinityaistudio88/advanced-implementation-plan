BEGIN;
CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK(email=lower(email)),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  tier text CHECK(tier IN ('essential','pro','omni')),
  packs jsonb NOT NULL DEFAULT '[]',
  paused boolean NOT NULL DEFAULT false,
  UNIQUE(customer_id,id)
);
CREATE TABLE login_tokens (
  hash text PRIMARY KEY CHECK(length(hash)=64),
  email text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX login_email_time ON login_tokens(email,expires_at);
CREATE TABLE sessions (
  hash text PRIMARY KEY CHECK(length(hash)=64),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE TABLE checkout_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  skus jsonb NOT NULL, price_ids jsonb NOT NULL,
  stripe_customer_id text, session_id text UNIQUE, payment_id text UNIQUE,
  paid_minor integer CHECK(paid_minor>=0),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','refunded','disputed','partial_refund')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX one_pending_checkout ON checkout_orders(workspace_id) WHERE state='pending';
CREATE TABLE payment_events (
  id text PRIMARY KEY, processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memory_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
  scope text NOT NULL DEFAULT 'personal' CHECK(scope='personal'),
  content text NOT NULL CHECK(length(content) BETWEEN 1 AND 12000),
  consent boolean NOT NULL CHECK(consent), sensitive boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE memory_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE memory_records FORCE ROW LEVEL SECURITY;
CREATE POLICY owned_memory ON memory_records TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT USAGE ON SCHEMA public TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON customers,workspaces,login_tokens,sessions,checkout_orders,payment_events TO trinity_one_app;
GRANT SELECT,INSERT,DELETE ON memory_records TO trinity_one_app;
GRANT INSERT ON audit_events TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
