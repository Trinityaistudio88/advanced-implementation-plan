BEGIN;
ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'self_hosted'
 CHECK(mode IN ('self_hosted','authorized','managed'));
-- How much of a run the plan's allowance covered; the rest came from bought packs.
ALTER TABLE inference_runs ADD COLUMN IF NOT EXISTS included bigint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS inference_managed_usage ON inference_runs(workspace_id,status) WHERE mode='managed';
COMMIT;
