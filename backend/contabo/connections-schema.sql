BEGIN;
CREATE TABLE IF NOT EXISTS provider_connections (
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('openai','anthropic','google')),
 version uuid NOT NULL, nonce text NOT NULL, ciphertext text NOT NULL,
 PRIMARY KEY(workspace_id,provider),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
-- Read-only metadata probes are pinned to one credential version and throttled per connection.
ALTER TABLE provider_connections ADD COLUMN IF NOT EXISTS metadata_check_id uuid;
ALTER TABLE provider_connections ADD COLUMN IF NOT EXISTS metadata_started_at timestamptz;
ALTER TABLE provider_connections ADD COLUMN IF NOT EXISTS metadata_checked_at timestamptz;
ALTER TABLE provider_connections ADD COLUMN IF NOT EXISTS metadata_model text;
ALTER TABLE provider_connections ADD COLUMN IF NOT EXISTS metadata_status text CHECK(metadata_status IN ('checking','available','denied','not_found','limited','unavailable','invalid_response'));
ALTER TABLE provider_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_connections FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_provider_connections ON provider_connections;
CREATE POLICY tenant_provider_connections ON provider_connections TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON provider_connections TO trinity_one_app;
COMMIT;
