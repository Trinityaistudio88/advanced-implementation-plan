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
-- Upgrade existing installations without removing published versions or execution history.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS archived_at timestamptz;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='workflow_runs_version_fk'
    AND conrelid='workflow_runs'::regclass) THEN
  ALTER TABLE workflow_runs ADD CONSTRAINT workflow_runs_version_fk
    FOREIGN KEY(workflow_id,version) REFERENCES workflow_versions(workflow_id,version)
    NOT VALID;
 END IF;
END $$;
ALTER TABLE workflow_runs VALIDATE CONSTRAINT workflow_runs_version_fk;

-- An invocation is recorded before calling a model or delegating external work. The owning
-- services use this link while holding the same workspace lock, not client-provided claims.
CREATE TABLE IF NOT EXISTS workflow_invocations (
 request_id uuid PRIMARY KEY,
 run_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 node_id text NOT NULL, generation integer NOT NULL, attempt integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('ai','action','agent')),
 lease_owner text NOT NULL,
 reserved_tokens integer NOT NULL DEFAULT 0 CHECK(reserved_tokens>=0),
 actual_tokens integer CHECK(actual_tokens>=0),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','settled','released','uncertain')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,run_id) REFERENCES workflow_runs(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workflow_invocations_run ON workflow_invocations(run_id,generation,node_id);

CREATE TABLE IF NOT EXISTS workflow_approvals (
 run_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 node_id text NOT NULL, generation integer NOT NULL, version integer NOT NULL,
 digest text NOT NULL, message text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','expired','cancelled')),
 expires_at timestamptz NOT NULL, decided_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(run_id,node_id,generation),
 FOREIGN KEY(customer_id,workspace_id,run_id) REFERENCES workflow_runs(customer_id,workspace_id,id) ON DELETE CASCADE
);

-- Reusable skill definitions are immutable versioned blocks, not an alternate execution engine.
CREATE TABLE IF NOT EXISTS workflow_skills (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_skills_name ON workflow_skills(workspace_id,lower(name))
 WHERE archived_at IS NULL;
CREATE TABLE IF NOT EXISTS workflow_skill_versions (
 skill_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0), definition jsonb NOT NULL,
 digest text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(skill_id,version),
 FOREIGN KEY(customer_id,workspace_id,skill_id) REFERENCES workflow_skills(customer_id,workspace_id,id)
 ON DELETE CASCADE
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
 FOREACH tbl IN ARRAY ARRAY['workflows','workflow_versions','workflow_runs','workflow_events','workflow_invocations','workflow_approvals','workflow_skills','workflow_skill_versions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
REVOKE DELETE ON workflows,workflow_runs FROM trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON workflows,workflow_runs,workflow_invocations,workflow_approvals TO trinity_one_app;
GRANT SELECT,INSERT ON workflow_versions,workflow_events,workflow_skill_versions TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON workflow_skills TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
