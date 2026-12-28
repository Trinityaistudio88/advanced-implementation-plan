BEGIN;
CREATE TABLE IF NOT EXISTS workflows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 draft jsonb NOT NULL,
 active_version integer,
 enabled boolean NOT NULL DEFAULT false,
 next_at timestamptz,
 hook_nonce text, hook_ciphertext text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
-- Published definitions are immutable: the application role may only insert them.
CREATE TABLE IF NOT EXISTS workflow_versions (
 workflow_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version integer NOT NULL, definition jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workflow_id,version),
 FOREIGN KEY(customer_id,workspace_id,workflow_id) REFERENCES workflows(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workflow_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, workflow_id uuid NOT NULL,
 version integer NOT NULL,
 trigger_key text NOT NULL,
 input jsonb NOT NULL DEFAULT '{}',
 state jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','waiting','paused','completed','failed','cancelled')),
 wake_at timestamptz NOT NULL DEFAULT now(),
 -- Raised by an explicit retry so failed steps request genuinely new work.
 generation integer NOT NULL DEFAULT 0,
 lease_owner text, lease_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 -- One row per trigger event: duplicate deliveries cannot start a second run.
 UNIQUE(workflow_id,trigger_key), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id,workflow_id) REFERENCES workflows(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workflow_runs_due ON workflow_runs(workspace_id,wake_at) WHERE status IN ('queued','running','waiting');
CREATE INDEX IF NOT EXISTS workflows_due ON workflows(workspace_id,next_at) WHERE enabled;
CREATE TABLE IF NOT EXISTS workflow_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 run_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 node_id text, kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,run_id) REFERENCES workflow_runs(customer_id,workspace_id,id) ON DELETE CASCADE
);
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['workflows','workflow_versions','workflow_runs','workflow_events'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON workflows,workflow_runs TO trinity_one_app;
GRANT SELECT,INSERT ON workflow_versions,workflow_events TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
