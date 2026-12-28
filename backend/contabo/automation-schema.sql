BEGIN;
CREATE TABLE IF NOT EXISTS automation_schedules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 request_id uuid NOT NULL, scope text NOT NULL CHECK(scope IN ('personal','business')),
 template text NOT NULL CHECK(template IN ('daily_brief','deadline_review')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 cadence_hours integer NOT NULL CHECK(cadence_hours IN (24,168)),
 next_at timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,request_id), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS automation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, schedule_id uuid NOT NULL,
 scheduled_at timestamptz NOT NULL, executed_at timestamptz NOT NULL DEFAULT now(),
 outcome jsonb NOT NULL,
 UNIQUE(schedule_id,scheduled_at), UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id,schedule_id) REFERENCES automation_schedules(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS workspace_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 scope text NOT NULL CHECK(scope IN ('personal','business')),
 source_key text NOT NULL, title text NOT NULL, body text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(workspace_id,source_key),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS inbox_preferences (
 workspace_id uuid PRIMARY KEY, customer_id uuid NOT NULL,
 timezone text NOT NULL, quiet_start text, quiet_end text, digest_at text,
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 id uuid PRIMARY KEY, customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 endpoint_hash text NOT NULL, nonce text NOT NULL, ciphertext text NOT NULL,
 failures integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,endpoint_hash),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
ALTER TABLE workspace_notifications ADD COLUMN IF NOT EXISTS pushed_at timestamptz;
ALTER TABLE inbox_preferences ADD COLUMN IF NOT EXISTS email_after_hours integer NOT NULL DEFAULT 0;
ALTER TABLE workspace_notifications ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
-- Process liveness only; holds nothing about any tenant.
CREATE TABLE IF NOT EXISTS worker_heartbeats (name text PRIMARY KEY, seen_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS automation_due ON automation_schedules(workspace_id,next_at) WHERE enabled;
CREATE INDEX IF NOT EXISTS notification_unread ON workspace_notifications(workspace_id,created_at) WHERE read_at IS NULL;
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['automation_schedules','automation_runs','workspace_notifications','inbox_preferences','push_subscriptions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON automation_schedules,workspace_notifications,inbox_preferences,worker_heartbeats TO trinity_one_app;
GRANT DELETE ON workspace_notifications TO trinity_one_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON push_subscriptions TO trinity_one_app;
GRANT SELECT,INSERT ON automation_runs TO trinity_one_app;
COMMIT;
