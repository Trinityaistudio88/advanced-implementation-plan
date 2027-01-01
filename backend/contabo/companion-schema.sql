BEGIN;
CREATE TABLE IF NOT EXISTS companion_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, session_id uuid NOT NULL,
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 platform text CHECK(platform IN ('desktop','mobile-web','desktop-web','android-native','ios-native')),
 credential_hash text NOT NULL CHECK(length(credential_hash)=64),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 paired_at timestamptz, last_seen_at timestamptz, revoked_at timestamptz,
 UNIQUE(customer_id,workspace_id,id),
 FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE,
 FOREIGN KEY(customer_id,session_id) REFERENCES sessions(customer_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS companion_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL, device_id uuid NOT NULL,
 request_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('note','link')),
 payload text NOT NULL CHECK(length(payload) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 decided_at timestamptz,
 UNIQUE(workspace_id,request_id),
 FOREIGN KEY(customer_id,workspace_id,device_id) REFERENCES companion_devices(customer_id,workspace_id,id) ON DELETE CASCADE
);
-- Relations refer exclusively to existing personal notes, not copies of their content.
CREATE UNIQUE INDEX IF NOT EXISTS memory_relation_owner ON memory_records(customer_id,workspace_id,id);
CREATE TABLE IF NOT EXISTS knowledge_relations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid NOT NULL, workspace_id uuid NOT NULL,
 source_id uuid NOT NULL, target_id uuid NOT NULL,
 relation text NOT NULL CHECK(relation IN ('related','preference','supports','contradicts')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(source_id<>target_id),
 UNIQUE(workspace_id,source_id,target_id,relation),
 FOREIGN KEY(customer_id,workspace_id,source_id) REFERENCES memory_records(customer_id,workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(customer_id,workspace_id,target_id) REFERENCES memory_records(customer_id,workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS companion_pending ON companion_requests(device_id,created_at) WHERE status='pending';
CREATE INDEX IF NOT EXISTS knowledge_target ON knowledge_relations(workspace_id,target_id);
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['companion_devices','companion_requests','knowledge_relations'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('DROP POLICY IF EXISTS tenant_scope ON %I',tbl);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO trinity_one_app USING (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true)) WITH CHECK (customer_id::text=current_setting(''trinity.customer_id'',true) AND workspace_id::text=current_setting(''trinity.workspace_id'',true))',tbl);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON companion_devices,companion_requests TO trinity_one_app;
GRANT SELECT,INSERT,DELETE ON knowledge_relations TO trinity_one_app;
-- Upgrade existing installations without replacing request history.
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS chat_access boolean NOT NULL DEFAULT false;
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS brief_access boolean NOT NULL DEFAULT false;
ALTER TABLE companion_devices DROP CONSTRAINT IF EXISTS companion_devices_platform_check;
ALTER TABLE companion_devices ADD CONSTRAINT companion_devices_platform_check CHECK(platform IN ('desktop','mobile-web','desktop-web','android-native','ios-native'));
ALTER TABLE companion_requests DROP CONSTRAINT IF EXISTS companion_requests_kind_check;
ALTER TABLE companion_requests ADD CONSTRAINT companion_requests_kind_check CHECK(kind IN ('note','link','visual'));
ALTER TABLE companion_requests ADD COLUMN IF NOT EXISTS image_data text;
ALTER TABLE companion_requests ADD COLUMN IF NOT EXISTS image_expires_at timestamptz;
ALTER TABLE companion_requests DROP CONSTRAINT IF EXISTS companion_image_bounded;
ALTER TABLE companion_requests ADD CONSTRAINT companion_image_bounded CHECK (
 (image_data IS NULL AND image_expires_at IS NULL) OR
 (kind='visual' AND status='accepted' AND image_data IS NOT NULL AND image_expires_at IS NOT NULL AND length(image_data) BETWEEN 4 AND 200000)
);
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS push_nonce text;
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS push_ciphertext text;
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS push_project text;
ALTER TABLE companion_devices ADD COLUMN IF NOT EXISTS push_registered_at timestamptz;
ALTER TABLE companion_requests ADD COLUMN IF NOT EXISTS native_push_claimed_at timestamptz;
ALTER TABLE companion_devices DROP CONSTRAINT IF EXISTS companion_push_bounded;
ALTER TABLE companion_devices ADD CONSTRAINT companion_push_bounded CHECK (
 (push_nonce IS NULL AND push_ciphertext IS NULL AND push_project IS NULL AND push_registered_at IS NULL)
 OR (platform IN ('android-native','ios-native') AND push_nonce IS NOT NULL AND length(push_nonce)=16
 AND push_ciphertext IS NOT NULL AND length(push_ciphertext) BETWEEN 32 AND 6000 AND push_project IS NOT NULL AND push_registered_at IS NOT NULL)
);
COMMIT;

