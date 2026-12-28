BEGIN;
-- Repair values that earlier releases stored as JSON strings instead of objects.
UPDATE inference_runs SET usage=(usage#>>'{}')::jsonb WHERE jsonb_typeof(usage)='string';
UPDATE automation_runs SET outcome=(outcome#>>'{}')::jsonb WHERE jsonb_typeof(outcome)='string';
CREATE TABLE IF NOT EXISTS workforce_agents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 version integer NOT NULL DEFAULT 1,
 config jsonb NOT NULL,
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workforce_agent_versions (
 agent_id uuid NOT NULL, version integer NOT NULL, config jsonb NOT NULL,
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(agent_id,version),
 FOREIGN KEY(customer_id,workspace_id,agent_id) REFERENCES workforce_agents(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workforce_teams (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=500),
 members jsonb NOT NULL,
 archived boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS missions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 request_id uuid NOT NULL,
 scope text NOT NULL CHECK(scope IN ('personal','business')),
 objective text NOT NULL CHECK(length(objective) BETWEEN 1 AND 4000),
 status text NOT NULL CHECK(status IN ('awaiting_clarification','awaiting_approval','queued','running','paused','verifying','correcting','completed','partially_completed','failed','cancelled','expired')),
 pause_reason text,
 classification jsonb NOT NULL,
 explanation text NOT NULL,
 options jsonb NOT NULL,
 document text NOT NULL DEFAULT '' CHECK(length(document)<=8000),
 plan_version integer NOT NULL DEFAULT 1,
 budget_calls integer NOT NULL CHECK(budget_calls BETWEEN 0 AND 40),
 corrections integer NOT NULL DEFAULT 0 CHECK(corrections BETWEEN 0 AND 2),
 verification jsonb,
 rating smallint CHECK(rating BETWEEN 1 AND 5),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 UNIQUE(workspace_id,request_id), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS missions_active ON missions(workspace_id,status,created_at);
CREATE TABLE IF NOT EXISTS mission_plans (
 mission_id uuid NOT NULL, version integer NOT NULL, plan jsonb NOT NULL,
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(mission_id,version),
 FOREIGN KEY(customer_id,workspace_id,mission_id) REFERENCES missions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mission_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 mission_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 key text NOT NULL, agent_id text NOT NULL, agent_name text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('work','review')),
 depends_on jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','needs_review','cancelled')),
 attempt integer NOT NULL DEFAULT 0,
 retries integer NOT NULL DEFAULT 0,
 request_id uuid,
 lease_owner text, lease_expires_at timestamptz,
 not_before timestamptz NOT NULL DEFAULT now(),
 output text, findings jsonb NOT NULL DEFAULT '[]',
 UNIQUE(mission_id,key), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id,mission_id) REFERENCES missions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS mission_tasks_claim ON mission_tasks(workspace_id,status,not_before);
CREATE TABLE IF NOT EXISTS mission_attempts (
 task_id uuid NOT NULL, attempt integer NOT NULL, request_id uuid NOT NULL,
 mission_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 model text, outcome text NOT NULL DEFAULT 'running',
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 PRIMARY KEY(task_id,attempt),
 FOREIGN KEY(customer_id,workspace_id,task_id) REFERENCES mission_tasks(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mission_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 mission_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 kind text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,mission_id) REFERENCES missions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS mission_events_cursor ON mission_events(mission_id,id);
CREATE TABLE IF NOT EXISTS mission_artifacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 mission_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 version integer NOT NULL, name text NOT NULL, mime text NOT NULL,
 content text NOT NULL, sha256 text NOT NULL, producers text NOT NULL,
 verification text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(mission_id,version),
 FOREIGN KEY(customer_id,workspace_id,mission_id) REFERENCES missions(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mission_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 mission_id uuid NOT NULL, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('handoff','correction_request')),
 sender text NOT NULL, recipient text NOT NULL, body text NOT NULL CHECK(length(body)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,mission_id) REFERENCES missions(customer_id,workspace_id,id) ON DELETE CASCADE
);
-- Plans are immutable; a new plan version replaces only the unstarted task list.
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['workforce_agents','workforce_agent_versions','workforce_teams','missions','mission_plans','mission_tasks','mission_attempts','mission_events','mission_artifacts','mission_messages'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON workforce_agents,workforce_teams,mission_tasks,mission_attempts TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON missions TO trinity_one_app;
GRANT SELECT,INSERT ON workforce_agent_versions,mission_plans,mission_events,mission_artifacts,mission_messages TO trinity_one_app;
GRANT DELETE ON mission_tasks TO trinity_one_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO trinity_one_app;
COMMIT;
