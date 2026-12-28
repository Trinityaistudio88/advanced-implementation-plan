BEGIN;
CREATE TABLE IF NOT EXISTS operation_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 request_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('personal','business')),
 kind text NOT NULL CHECK(kind IN ('task','goal','reminder')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 400),
 specialist text NOT NULL CHECK(specialist IN ('life','business','scheduler')),
 due_at timestamptz,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,request_id),
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS operation_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, plan_id uuid NOT NULL UNIQUE,
 scope text NOT NULL CHECK(scope IN ('personal','business')),
 kind text NOT NULL CHECK(kind IN ('task','goal','reminder')),
 title text NOT NULL, due_at timestamptz, completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(customer_id,workspace_id,plan_id) REFERENCES operation_plans(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS operation_feedback (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, plan_id uuid NOT NULL,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5), note text NOT NULL CHECK(length(note)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,plan_id),
 FOREIGN KEY(customer_id,workspace_id,plan_id) REFERENCES operation_plans(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS operation_due ON operation_items(workspace_id,due_at) WHERE completed_at IS NULL;
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['operation_plans','operation_items','operation_feedback'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON operation_plans,operation_items TO trinity_one_app;
GRANT SELECT,INSERT ON operation_feedback TO trinity_one_app;
COMMIT;
