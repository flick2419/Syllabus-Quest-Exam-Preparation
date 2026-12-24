-- Apply in one transaction, development branch first. No existing study rows are changed.
ALTER TABLE sq.users ADD COLUMN IF NOT EXISTS auth_epoch integer NOT NULL DEFAULT 0;
ALTER TABLE sq.users ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS auth_epoch integer;
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS role_at_issue text;
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS security_started_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS last_activity_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS mfa_verified boolean NOT NULL DEFAULT false;
ALTER TABLE sq.sessions ADD COLUMN IF NOT EXISTS recovery_at timestamptz;
UPDATE sq.sessions s SET auth_epoch=u.auth_epoch,role_at_issue=u.role FROM sq.users u WHERE s.user_id=u.id AND (s.auth_epoch IS NULL OR s.role_at_issue IS NULL);
CREATE TABLE IF NOT EXISTS sq.admin_mfa (
 user_id uuid PRIMARY KEY REFERENCES sq.users(id) ON DELETE CASCADE,
 secret_cipher text,
 last_step bigint NOT NULL DEFAULT -1,
 recovery_hashes text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(recovery_hashes)<=10),
 pending_cipher text,
 pending_session text,
 pending_until timestamptz,
 CHECK ((pending_cipher IS NULL AND pending_session IS NULL AND pending_until IS NULL) OR (pending_cipher IS NOT NULL AND pending_session IS NOT NULL AND pending_until IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS sq.security_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event text NOT NULL CHECK (char_length(event) BETWEEN 1 AND 80),
 subject_hash text CHECK (subject_hash IS NULL OR length(subject_hash)=64),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sq_security_events_time ON sq.security_events(created_at);
CREATE INDEX IF NOT EXISTS sq_sessions_expiry ON sq.sessions(expires_at);
CREATE INDEX IF NOT EXISTS sq_rate_limits_window ON sq.rate_limits(window_start);
GRANT SELECT, INSERT, UPDATE, DELETE ON sq.admin_mfa TO sq_runtime;
REVOKE ALL PRIVILEGES ON sq.security_events FROM sq_runtime;
GRANT INSERT ON sq.security_events TO sq_runtime;
REVOKE UPDATE ON SEQUENCE sq.security_events_id_seq, sq.audit_log_id_seq FROM sq_runtime;
REVOKE UPDATE, DELETE, TRUNCATE ON sq.audit_log FROM sq_runtime;
-- Runtime can maintain identities, but cannot assign a role or modify immutable identifiers.
REVOKE INSERT, UPDATE ON sq.users FROM sq_runtime;
GRANT INSERT(username,display_name,password_hash,public_name) ON sq.users TO sq_runtime;
GRANT UPDATE(username,display_name,password_hash,public_name,last_seen_at,progress_generation,last_ip,auth_epoch,mfa_enabled) ON sq.users TO sq_runtime;
-- An older application may still insert sessions for unenrolled users during a rollback.
-- An enrolled account cannot receive a password-only session from an older deployment.
CREATE OR REPLACE FUNCTION sq.session_credentials() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,sq AS $$
DECLARE expected sq.users%ROWTYPE;
BEGIN
 SELECT * INTO STRICT expected FROM sq.users WHERE id=NEW.user_id;
 IF NEW.auth_epoch IS NULL THEN NEW.auth_epoch:=expected.auth_epoch; END IF;
 IF NEW.role_at_issue IS NULL THEN NEW.role_at_issue:=expected.role; END IF;
 IF NEW.auth_epoch<>expected.auth_epoch OR NEW.role_at_issue<>expected.role OR (expected.mfa_enabled AND NOT NEW.mfa_verified) THEN
  RAISE EXCEPTION 'Session authentication requirements not met' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER sq_session_credentials BEFORE INSERT ON sq.sessions FOR EACH ROW EXECUTE FUNCTION sq.session_credentials();
ALTER TABLE sq.sessions ALTER COLUMN auth_epoch SET NOT NULL;
ALTER TABLE sq.sessions ALTER COLUMN role_at_issue SET NOT NULL;
-- Owner-managed role changes revoke previous sessions and produce an append-only event.
CREATE OR REPLACE FUNCTION sq.role_changed() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,sq AS $$
BEGIN
 IF OLD.role IS DISTINCT FROM NEW.role THEN
  DELETE FROM sq.sessions WHERE user_id=NEW.id;
  INSERT INTO sq.security_events(event) VALUES ('role-changed');
 END IF;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER sq_role_changed AFTER UPDATE OF role ON sq.users FOR EACH ROW EXECUTE FUNCTION sq.role_changed();
