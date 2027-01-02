BEGIN;
CREATE TABLE IF NOT EXISTS inference_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 request_id uuid NOT NULL, model text NOT NULL,
 status text NOT NULL CHECK(status IN ('reserved','settled','released','review')),
 maximum bigint NOT NULL CHECK(maximum>=0), actual bigint CHECK(actual>=0 AND actual<=maximum),
 usage jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,request_id,model),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS inference_workspace_time ON inference_runs(workspace_id,created_at);
ALTER TABLE inference_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE inference_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_inference ON inference_runs;
CREATE POLICY tenant_inference ON inference_runs TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
GRANT SELECT,INSERT,UPDATE ON inference_runs TO trinity_one_app;
CREATE TABLE IF NOT EXISTS workspace_budgets (
 workspace_id uuid PRIMARY KEY, customer_id uuid NOT NULL,
 daily_tokens integer CHECK(daily_tokens>=0), monthly_tokens integer CHECK(monthly_tokens>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE workspace_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_budgets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_scope ON workspace_budgets;
CREATE POLICY tenant_scope ON workspace_budgets TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
GRANT SELECT,INSERT,UPDATE ON workspace_budgets TO trinity_one_app;
ALTER TABLE workspace_budgets ADD COLUMN IF NOT EXISTS daily_cents integer CHECK(daily_cents>=0);
ALTER TABLE workspace_budgets ADD COLUMN IF NOT EXISTS monthly_cents integer CHECK(monthly_cents>=0);
ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS cost_micros bigint CHECK(cost_micros>=0);
-- Owner's routing preferences: which model first, which never, how many agents at once.
ALTER TABLE workspace_budgets ADD COLUMN IF NOT EXISTS preferred_model text CHECK(length(preferred_model)<=200);
ALTER TABLE workspace_budgets ADD COLUMN IF NOT EXISTS blocked_models jsonb NOT NULL DEFAULT '[]';
ALTER TABLE workspace_budgets ADD COLUMN IF NOT EXISTS max_agents integer CHECK(max_agents BETWEEN 1 AND 20);
-- The owner's own written skills (SKILL.md). Text only: they hold no tools or permissions.
CREATE TABLE IF NOT EXISTS instruction_skills (
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 64),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 1024),
 instructions text NOT NULL CHECK(length(instructions) BETWEEN 1 AND 6000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,name),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE instruction_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE instruction_skills FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_scope ON instruction_skills;
CREATE POLICY tenant_scope ON instruction_skills TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON instruction_skills TO trinity_one_app;
-- What the owner wrote about themselves and their business, so answers fit them.
CREATE TABLE IF NOT EXISTS owner_profiles (
 workspace_id uuid PRIMARY KEY, customer_id uuid NOT NULL,
 content text NOT NULL CHECK(length(content) BETWEEN 1 AND 2000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE owner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE owner_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_scope ON owner_profiles;
CREATE POLICY tenant_scope ON owner_profiles TO trinity_one_app
 USING (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true))
 WITH CHECK (customer_id::text=current_setting('trinity.customer_id',true) AND workspace_id::text=current_setting('trinity.workspace_id',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON owner_profiles TO trinity_one_app;
COMMIT;
