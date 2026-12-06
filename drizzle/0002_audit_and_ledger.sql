CREATE TYPE "app"."actor_type" AS ENUM('user', 'system', 'provider', 'worker');--> statement-breakpoint
CREATE TYPE "app"."ledger_account_code" AS ENUM('cash_clearing', 'psp_receivable', 'sales_holding', 'refunds_payable', 'psp_fees', 'chargebacks', 'beneficiary_payable', 'prize_expense', 'delivery_expense', 'unidentified_receipts');--> statement-breakpoint
CREATE TYPE "app"."ledger_direction" AS ENUM('debit', 'credit');--> statement-breakpoint
CREATE TABLE "app"."audit_chain_head" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"sequence" bigint DEFAULT 0 NOT NULL,
	"event_hash" varchar(64) DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sequence" bigint NOT NULL,
	"organization_id" uuid,
	"raffle_id" uuid,
	"actor_user_id" uuid,
	"actor_type" "app"."actor_type" NOT NULL,
	"action" varchar(128) NOT NULL,
	"target_type" varchar(128) NOT NULL,
	"target_id" uuid,
	"request_id" uuid,
	"ip_address" "inet",
	"user_agent" varchar(1024) DEFAULT '' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload_sha256" varchar(64) NOT NULL,
	"previous_event_hash" varchar(64) DEFAULT '' NOT NULL,
	"event_hash" varchar(64) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	CONSTRAINT "audit_events_sequence_unique" UNIQUE("sequence"),
	CONSTRAINT "audit_events_eventHash_unique" UNIQUE("event_hash")
);
--> statement-breakpoint
CREATE TABLE "app"."ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"raffle_id" uuid,
	"order_id" uuid,
	"payment_id" uuid,
	"account_code" "app"."ledger_account_code" NOT NULL,
	"direction" "app"."ledger_direction" NOT NULL,
	"currency" char(3) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"external_reference" varchar(255) DEFAULT '' NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"description" varchar(512) NOT NULL,
	CONSTRAINT "ledger_entries_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ck_ledger_entry_amount_positive" CHECK ("app"."ledger_entries"."amount" > 0)
);
--> statement-breakpoint
CREATE INDEX "audit_events_action_occurred_at_index" ON "app"."audit_events" USING btree ("action","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_events_raffle_id_occurred_at_index" ON "app"."audit_events" USING btree ("raffle_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_events_organization_id_occurred_at_index" ON "app"."audit_events" USING btree ("organization_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_events_target_type_target_id_index" ON "app"."audit_events" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "audit_events_request_id_index" ON "app"."audit_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_transaction_id_index" ON "app"."ledger_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_raffle_id_occurred_at_index" ON "app"."ledger_entries" USING btree ("raffle_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_payment_id_occurred_at_index" ON "app"."ledger_entries" USING btree ("payment_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_account_code_occurred_at_index" ON "app"."ledger_entries" USING btree ("account_code","occurred_at");