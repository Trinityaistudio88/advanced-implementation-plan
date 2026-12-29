BEGIN;
CREATE TABLE IF NOT EXISTS mcp_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 url text NOT NULL,
 secret_nonce text, secret_ciphertext text,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','ready','error')),
 tools jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'mcp';
-- True when the sealed secret is a renewable OAuth token set rather than a pasted key.
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS oauth boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS oauth_attempts (
 state_hash text PRIMARY KEY, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 verifier text NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE oauth_attempts ADD COLUMN IF NOT EXISTS connection_id uuid;
ALTER TABLE oauth_attempts ADD COLUMN IF NOT EXISTS nonce text;
ALTER TABLE oauth_attempts ADD COLUMN IF NOT EXISTS ciphertext text;
CREATE TABLE IF NOT EXISTS action_watches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 url text NOT NULL, cadence_hours integer NOT NULL CHECK(cadence_hours IN (1,24,168)),
 next_at timestamptz NOT NULL DEFAULT now(), last_sha text,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,url),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS action_controls (
 workspace_id uuid PRIMARY KEY, customer_id uuid NOT NULL,
 stopped boolean NOT NULL DEFAULT false,
 autonomy text NOT NULL DEFAULT 'ask_always' CHECK(autonomy IN ('ask_always','read_automatically')),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 request_id uuid NOT NULL,
 tool text NOT NULL, input jsonb NOT NULL,
 risk smallint NOT NULL CHECK(risk BETWEEN 0 AND 4),
 digest text NOT NULL,
 status text NOT NULL CHECK(status IN ('awaiting_approval','queued','executing','completed','completed_with_limitations','failed','outcome_uncertain','cancelled','expired')),
 code text,
 approved_at timestamptz,
 attempt integer NOT NULL DEFAULT 0,
 lease_owner text, lease_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '1 day',
 UNIQUE(workspace_id,request_id), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE actions ADD COLUMN IF NOT EXISTS watch_id uuid;
CREATE INDEX IF NOT EXISTS actions_queue ON actions(workspace_id,status,created_at);
-- The application role can never rewrite history or evidence; it may only delete whole records.
CREATE TABLE IF NOT EXISTS action_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 action_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,action_id) REFERENCES actions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS action_evidence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 action_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 attempt integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('text','screenshot','result')),
 content text NOT NULL, sha256 text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,action_id) REFERENCES actions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS action_authorizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 tool text NOT NULL, summary text NOT NULL, scope text NOT NULL,
 max_uses integer NOT NULL CHECK(max_uses BETWEEN 1 AND 100),
 used integer NOT NULL DEFAULT 0 CHECK(used<=max_uses),
 expires_at timestamptz NOT NULL, revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['mcp_connections','oauth_attempts','action_watches','action_controls','actions','action_events','action_evidence','action_authorizations'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON mcp_connections TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON action_controls TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON actions,action_watches TO trinity_one_app;
GRANT SELECT,INSERT,DELETE ON oauth_attempts,action_evidence TO trinity_one_app;
GRANT SELECT,INSERT ON action_events TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON action_authorizations TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
