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
-- Circuit breaker: automatic triggers stop after repeated failures until the owner resumes them.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS suspended_at timestamptz;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS resumed_at timestamptz;
-- Watch triggers.
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS watch_action uuid;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS watch_digest text;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS watch_failures integer NOT NULL DEFAULT 0;
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS watch_error text;
-- Nested runs.
ALTER TABLE workflow_runs ADD COLUMN IF NOT EXISTS parent_run_id uuid;
ALTER TABLE workflow_runs ADD COLUMN IF NOT EXISTS depth smallint NOT NULL DEFAULT 0;
ALTER TABLE workflow_runs ADD COLUMN IF NOT EXISTS paused_by_parent boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS workflow_runs_parent ON workflow_runs(parent_run_id) WHERE parent_run_id IS NOT NULL;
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

ALTER TABLE workflow_approvals ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'approval';
ALTER TABLE workflows ADD COLUMN IF NOT EXISTS snoozed_until timestamptz;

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
ALTER TABLE workflow_skills ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT ''
 CHECK(length(description)<=1000);
-- The successful run a version was saved from, when it was saved from one.
ALTER TABLE workflow_skill_versions ADD COLUMN IF NOT EXISTS source_run_id uuid;
-- Usage examples that double as dry-run tests; versioned with the steps they describe.
ALTER TABLE workflow_skill_versions ADD COLUMN IF NOT EXISTS examples jsonb NOT NULL DEFAULT '[]';
-- Separate from shared or workflow memory: private, consented notes survive skill versions.
CREATE TABLE IF NOT EXISTS workflow_skill_memory (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 skill_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 content text NOT NULL CHECK(length(content) BETWEEN 1 AND 4000),
 created_at timestamptz NOT NULL DEFAULT now(),
 content_digest text NOT NULL,
 UNIQUE(skill_id,content_digest),
 FOREIGN KEY(customer_id,workspace_id,skill_id) REFERENCES workflow_skills(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workflow_skill_benchmarks (
 id uuid PRIMARY KEY, skill_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version integer NOT NULL, digest text NOT NULL, status text NOT NULL DEFAULT 'running'
 CHECK(status IN ('running','completed','stopped','uncertain')),
 report jsonb, created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,skill_id) REFERENCES workflow_skills(customer_id,workspace_id,id) ON DELETE CASCADE
);
-- Long-running objectives above individual workflows. History is append-only.
CREATE TABLE IF NOT EXISTS objectives (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
 criteria jsonb NOT NULL, deadline date, next_action text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','abandoned')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE objectives ADD COLUMN IF NOT EXISTS autopilot_per_day integer CHECK(autopilot_per_day BETWEEN 1 AND 24);
ALTER TABLE objectives ADD COLUMN IF NOT EXISTS autopilot_until timestamptz;
ALTER TABLE objectives ADD COLUMN IF NOT EXISTS priority smallint NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 3);
ALTER TABLE objectives ADD COLUMN IF NOT EXISTS risks text NOT NULL DEFAULT '' CHECK(length(risks)<=2000);
CREATE TABLE IF NOT EXISTS objective_workflows (
 objective_id uuid NOT NULL, workflow_id uuid NOT NULL,
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 PRIMARY KEY(objective_id,workflow_id),
 FOREIGN KEY(customer_id,workspace_id,objective_id) REFERENCES objectives(customer_id,workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(customer_id,workspace_id,workflow_id) REFERENCES workflows(customer_id,workspace_id,id) ON DELETE CASCADE
);
ALTER TABLE objective_workflows ADD COLUMN IF NOT EXISTS days_before integer CHECK(days_before BETWEEN 0 AND 90);
CREATE TABLE IF NOT EXISTS objective_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 objective_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,objective_id) REFERENCES objectives(customer_id,workspace_id,id) ON DELETE CASCADE
);
-- Owner-written notes that are added to one workflow's model steps.
CREATE TABLE IF NOT EXISTS workflow_lessons (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workflow_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 text text NOT NULL CHECK(length(text) BETWEEN 1 AND 300),
 created_at timestamptz NOT NULL DEFAULT now(),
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
-- Documents the owner or an automation keeps. Every change is a new version.
CREATE TABLE IF NOT EXISTS artifacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 project text NOT NULL DEFAULT '' CHECK(length(project)<=80),
 mime text NOT NULL, archived_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS artifacts_name ON artifacts(workspace_id,lower(name)) WHERE archived_at IS NULL;
CREATE TABLE IF NOT EXISTS artifact_versions (
 artifact_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version integer NOT NULL, content text NOT NULL, sha256 text NOT NULL, source text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(artifact_id,version),
 FOREIGN KEY(customer_id,workspace_id,artifact_id) REFERENCES artifacts(customer_id,workspace_id,id) ON DELETE CASCADE
);
-- Declarative packages of skills. They hold no code.
CREATE TABLE IF NOT EXISTS plugins (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 key text NOT NULL, name text NOT NULL, publisher text NOT NULL,
 enabled boolean NOT NULL DEFAULT true, version text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,key), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS plugin_versions (
 plugin_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version text NOT NULL, manifest jsonb NOT NULL, digest text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(plugin_id,version),
 FOREIGN KEY(customer_id,workspace_id,plugin_id) REFERENCES plugins(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workflow_gaps (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 objective text NOT NULL CHECK(length(objective) BETWEEN 1 AND 2000),
 created_at timestamptz NOT NULL DEFAULT now(), ready_at timestamptz,
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_gaps_objective ON workflow_gaps(workspace_id,md5(objective));
ALTER TABLE workflow_skills ADD COLUMN IF NOT EXISTS plugin_id uuid;
-- Text conversations: composite ownership and cascade deletion of every turn.
CREATE TABLE IF NOT EXISTS chat_conversations (
 id uuid PRIMARY KEY, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 scope text NOT NULL CHECK(scope IN ('personal','business')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 48),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chat_turns (
 request_id uuid PRIMARY KEY, conversation_id uuid NOT NULL,
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 question text NOT NULL CHECK(length(question) BETWEEN 1 AND 6000),
 answer text CHECK(length(answer) BETWEEN 1 AND 12000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','failed','completed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((status='completed')=(answer IS NOT NULL)),
 FOREIGN KEY(customer_id,workspace_id,conversation_id) REFERENCES chat_conversations(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS chat_turns_conversation ON chat_turns(conversation_id,created_at);
CREATE INDEX IF NOT EXISTS chat_conversations_workspace ON chat_conversations(workspace_id,updated_at DESC);
-- Empty means shared memory; otherwise only that automation reads it.
ALTER TABLE memory_records ADD COLUMN IF NOT EXISTS workflow_id uuid;
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['workflows','workflow_versions','workflow_runs','workflow_events','workflow_invocations','workflow_approvals','workflow_skills','workflow_skill_versions','workflow_skill_memory','workflow_skill_benchmarks','objectives','objective_workflows','objective_events','workflow_lessons','artifacts','artifact_versions','plugins','plugin_versions','workflow_gaps','chat_conversations','chat_turns'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
REVOKE DELETE ON workflows,workflow_runs FROM trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON workflows,workflow_runs,workflow_invocations,workflow_approvals TO trinity_one_app;
GRANT SELECT,INSERT ON workflow_versions,workflow_events,workflow_skill_versions TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON workflow_skills,objectives TO trinity_one_app;
GRANT SELECT,INSERT ON objective_workflows,objective_events TO trinity_one_app;
GRANT UPDATE(days_before) ON objective_workflows TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON workflow_skill_benchmarks TO trinity_one_app;
GRANT SELECT,INSERT,DELETE ON workflow_skill_memory TO trinity_one_app;
GRANT SELECT,INSERT,DELETE ON workflow_lessons TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON workflow_gaps TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON artifacts,plugins TO trinity_one_app;
GRANT SELECT,INSERT ON artifact_versions,plugin_versions TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON chat_conversations TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE ON chat_turns TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
