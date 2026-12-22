-- Additive migration; apply to the test branch before production as sq_owner.
ALTER TABLE sq.users ADD COLUMN IF NOT EXISTS progress_generation integer NOT NULL DEFAULT 0;
ALTER TABLE sq.users ADD COLUMN IF NOT EXISTS last_ip inet;
CREATE TABLE IF NOT EXISTS sq.browser_accounts (
 token_hash text PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES sq.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sq_browser_accounts_user ON sq.browser_accounts(user_id);
CREATE TABLE IF NOT EXISTS sq.banned_ips (
 ip inet PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON sq.browser_accounts, sq.banned_ips TO sq_runtime;
