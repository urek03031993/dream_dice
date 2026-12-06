-- Domain invariants enforced by Postgres (spec §3).

-- Immutable records.
CREATE TRIGGER self_exclusions_immutable
	BEFORE UPDATE OR DELETE ON app.self_exclusions
	FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER payment_webhook_events_immutable
	BEFORE UPDATE OR DELETE ON app.payment_webhook_events
	FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER official_result_evidence_immutable
	BEFORE UPDATE OR DELETE ON app.official_result_evidence
	FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER eligibility_manifests_immutable
	BEFORE UPDATE OR DELETE ON app.eligibility_manifests
	FOR EACH ROW EXECUTE FUNCTION app.forbid_mutation();
--> statement-breakpoint

-- A draw rule is frozen once its raffle leaves the editable states.
CREATE OR REPLACE FUNCTION app.draw_rule_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	raffle_state app.raffle_status;
BEGIN
	SELECT status INTO raffle_state FROM app.raffles WHERE id = OLD.raffle_id;
	IF raffle_state NOT IN ('draft', 'under_review', 'approved') THEN
		RAISE EXCEPTION 'draw rule % is frozen: raffle is %', OLD.id, raffle_state
			USING ERRCODE = 'restrict_violation';
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER draw_rule_versions_frozen
	BEFORE UPDATE OR DELETE ON app.draw_rule_versions
	FOR EACH ROW EXECUTE FUNCTION app.draw_rule_guard();
--> statement-breakpoint

-- Foreign keys between domains declared in different schema files.
ALTER TABLE app.audit_events
	ADD CONSTRAINT audit_events_raffle_id_fk FOREIGN KEY (raffle_id) REFERENCES app.raffles (id),
	ADD CONSTRAINT audit_events_organization_id_fk FOREIGN KEY (organization_id) REFERENCES app.organizations (id);
--> statement-breakpoint
ALTER TABLE app.ledger_entries
	ADD CONSTRAINT ledger_entries_raffle_id_fk FOREIGN KEY (raffle_id) REFERENCES app.raffles (id),
	ADD CONSTRAINT ledger_entries_order_id_fk FOREIGN KEY (order_id) REFERENCES app.orders (id),
	ADD CONSTRAINT ledger_entries_payment_id_fk FOREIGN KEY (payment_id) REFERENCES app.payments (id);
--> statement-breakpoint
ALTER TABLE app.compliance_alerts
	ADD CONSTRAINT compliance_alerts_order_id_fk FOREIGN KEY (order_id) REFERENCES app.orders (id);
--> statement-breakpoint
ALTER TABLE app.payment_declarations
	ADD CONSTRAINT payment_declarations_statement_line_id_fk
	FOREIGN KEY (statement_line_id) REFERENCES app.statement_lines (id);
--> statement-breakpoint

-- Owners reference Supabase Auth users (only on Supabase; CI's plain Postgres has no auth schema).
-- Users are banned on erasure, never deleted, so RESTRICT is safe.
DO $$
DECLARE
	ref record;
BEGIN
	IF to_regclass('auth.users') IS NULL THEN
		RETURN;
	END IF;
	FOR ref IN SELECT * FROM (VALUES
		('organization_memberships', 'user_id'),
		('staff_members', 'user_id'),
		('player_profiles', 'user_id'),
		('spending_limits', 'user_id'),
		('self_exclusions', 'user_id'),
		('orders', 'buyer_id'),
		('tickets', 'owner_id'),
		('prize_fulfilments', 'claimant_id')
	) AS t(tbl, col)
	LOOP
		EXECUTE format(
			'ALTER TABLE app.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES auth.users (id) ON DELETE RESTRICT',
			ref.tbl, ref.tbl || '_' || ref.col || '_auth_fk', ref.col
		);
	END LOOP;
END $$;
--> statement-breakpoint

SELECT app.secure_all_tables();
