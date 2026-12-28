BEGIN;
ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'self_hosted'
 CHECK(mode IN ('self_hosted','authorized','managed'));
CREATE INDEX IF NOT EXISTS inference_managed_usage ON inference_runs(workspace_id,status) WHERE mode='managed';
COMMIT;
