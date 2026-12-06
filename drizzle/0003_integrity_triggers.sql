-- Integrity rules enforced by Postgres (spec §3), on top of the service checks.

-- Every table in schema "app" gets RLS with no policies, as a second barrier
-- behind the REST lock-down. Later migrations call this again for new tables.
CREATE OR REPLACE FUNCTION app.secure_all_tables() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
	t record;
BEGIN
	FOR t IN SELECT c.oid::regclass AS name
		FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = 'app' AND c.relkind = 'r' AND NOT c.relrowsecurity
	LOOP
		EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.name);
	END LOOP;
END $$;
--> statement-breakpoint

-- Immutable records: any UPDATE or DELETE raises. Attach with
-- CREATE TRIGGER ... BEFORE UPDATE OR DELETE ... EXECUTE FUNCTION app.forbid_mutation().
-- TRUNCATE is not a row operation, so the test harness can still empty tables.
CREATE OR REPLACE FUNCTION app.forbid_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
	END IF;
	RAISE EXCEPTION '% is immutable; create a new compensating record', TG_TABLE_NAME
		USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint

-- Audit events: immutable, except redacting ip_address and user_agent (both outside the hash).
CREATE OR REPLACE FUNCTION app.audit_events_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'UPDATE'
		AND NEW.ip_address IS NULL
		AND NEW.user_agent = ''
		AND (to_jsonb(NEW) - 'ip_address' - 'user_agent') = (to_jsonb(OLD) - 'ip_address' - 'user_agent')
	THEN
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'audit_events rows cannot be deleted' USING ERRCODE = 'restrict_violation';
	END IF;
	RAISE EXCEPTION 'audit_events is immutable; create a new compensating record'
		USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint

CREATE TRIGGER audit_events_immutable
	BEFORE UPDATE OR DELETE ON app.audit_events
	FOR EACH ROW EXECUTE FUNCTION app.audit_events_guard();
--> statement-breakpoint

-- The chain head only moves forward, one step at a time, onto an event that exists.
CREATE OR REPLACE FUNCTION app.audit_chain_head_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'audit_chain_head cannot be deleted' USING ERRCODE = 'restrict_violation';
	END IF;
	IF NEW.id <> 1 OR NEW.sequence <> OLD.sequence + 1 OR NOT EXISTS (
		SELECT 1 FROM app.audit_events e
		WHERE e.sequence = NEW.sequence AND e.event_hash = NEW.event_hash
			AND e.previous_event_hash = OLD.event_hash
	) THEN
		RAISE EXCEPTION 'audit_chain_head can only advance to the next recorded event'
			USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN NEW;
END $$;
--> statement-breakpoint

CREATE TRIGGER audit_chain_head_forward_only
	BEFORE UPDATE OR DELETE ON app.audit_chain_head
	FOR EACH ROW EXECUTE FUNCTION app.audit_chain_head_guard();
--> statement-breakpoint

ALTER TABLE app.audit_chain_head ADD CONSTRAINT ck_audit_chain_head_singleton CHECK (id = 1);
--> statement-breakpoint

CREATE TRIGGER ledger_entries_immutable
	BEFORE UPDATE OR DELETE ON app.ledger_entries
	FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
--> statement-breakpoint

-- Balanced ledger: checked at COMMIT for every transaction_id touched, so a
-- transaction can insert its legs one by one but can never commit unbalanced.
CREATE OR REPLACE FUNCTION app.ledger_balance_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	balance numeric;
	currencies int;
BEGIN
	SELECT
		coalesce(sum(CASE WHEN direction = 'debit' THEN amount ELSE -amount END), 0),
		count(DISTINCT currency)
	INTO balance, currencies
	FROM app.ledger_entries
	WHERE transaction_id = NEW.transaction_id;
	IF balance <> 0 THEN
		RAISE EXCEPTION 'ledger transaction % is unbalanced by %', NEW.transaction_id, balance
			USING ERRCODE = 'check_violation';
	END IF;
	IF currencies > 1 THEN
		RAISE EXCEPTION 'ledger transaction % mixes currencies', NEW.transaction_id
			USING ERRCODE = 'check_violation';
	END IF;
	RETURN NULL;
END $$;
--> statement-breakpoint

CREATE CONSTRAINT TRIGGER ledger_entries_balanced
	AFTER INSERT ON app.ledger_entries
	DEFERRABLE INITIALLY DEFERRED
	FOR EACH ROW EXECUTE FUNCTION app.ledger_balance_check();
--> statement-breakpoint

-- Actors reference Supabase Auth users. auth.users exists only on Supabase, so
-- a plain Postgres (CI) skips the foreign key. Users are banned, never deleted.
DO $$
BEGIN
	IF to_regclass('auth.users') IS NOT NULL THEN
		ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_actor_user_id_fk
			FOREIGN KEY (actor_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT;
	END IF;
END $$;
--> statement-breakpoint

SELECT app.secure_all_tables();
