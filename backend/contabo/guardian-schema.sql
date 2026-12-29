BEGIN;
-- A random public identifier is separate from the bearer-token hash; old sessions remain valid.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz;
UPDATE sessions SET created_at=expires_at-interval '7 days' WHERE created_at IS NULL;
ALTER TABLE sessions ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE sessions ALTER COLUMN created_at SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_public_id ON sessions(id);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_customer_id ON sessions(customer_id,id);
CREATE INDEX IF NOT EXISTS sessions_active_customer ON sessions(customer_id,expires_at) WHERE revoked_at IS NULL;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS session_id uuid;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='push_subscriptions'::regclass AND conname='push_session_owner') THEN
  ALTER TABLE push_subscriptions ADD CONSTRAINT push_session_owner
   FOREIGN KEY(customer_id,session_id) REFERENCES sessions(customer_id,id) ON DELETE CASCADE;
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS push_session_lookup ON push_subscriptions(customer_id,session_id);
COMMIT;
