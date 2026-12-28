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
CREATE INDEX IF NOT EXISTS actions_queue ON actions(workspace_id,status,created_at);
-- Append-only: the application role can never rewrite history or evidence.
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
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['mcp_connections','action_controls','actions','action_events','action_evidence'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON mcp_connections TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON action_controls,actions TO trinity_one_app;
GRANT SELECT,INSERT ON action_events,action_evidence TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
