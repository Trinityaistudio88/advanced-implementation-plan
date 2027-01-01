-- Additive and safe to run again.
BEGIN;
-- One key per workspace. Only its hash is kept; the plan is read from the workspace, never from the key.
CREATE TABLE IF NOT EXISTS access_keys (
  workspace_id uuid PRIMARY KEY,
  customer_id uuid NOT NULL,
  hash text NOT NULL UNIQUE CHECK(length(hash)=64),
  generation integer NOT NULL DEFAULT 1 CHECK(generation>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  last_used_at timestamptz,
  FOREIGN KEY(customer_id,workspace_id) REFERENCES workspaces(customer_id,id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE ON access_keys TO trinity_one_app;
-- Marks the devices that entered the key, so they can be limited and signed out with it.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS key_signed_in_at timestamptz;
COMMIT;
