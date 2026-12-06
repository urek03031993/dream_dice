CREATE TYPE "app"."membership_role" AS ENUM('owner', 'compliance', 'campaign_operator', 'finance', 'logistics', 'auditor', 'support');--> statement-breakpoint
CREATE TYPE "app"."organization_status" AS ENUM('pending', 'active', 'suspended', 'archived');--> statement-breakpoint
CREATE TYPE "app"."organization_type" AS ENUM('operator', 'beneficiary', 'logistics', 'payment_partner');--> statement-breakpoint
CREATE TYPE "app"."staff_role" AS ENUM('admin', 'staff');--> statement-breakpoint
CREATE TYPE "app"."alert_kind" AS ENUM('aml_single_transaction', 'aml_rolling_volume', 'refund_after_eligibility', 'chargeback_after_eligibility', 'duplicate_payment_reference', 'unidentified_receipt');--> statement-breakpoint
CREATE TYPE "app"."alert_status" AS ENUM('open', 'dismissed', 'reported');--> statement-breakpoint
CREATE TYPE "app"."document_type" AS ENUM('legal_representation', 'tax_registration', 'authorization', 'terms_and_conditions', 'prize_ownership', 'prize_valuation', 'delivery_commitment', 'notarial_record', 'identity_document', 'delivery_receipt', 'customs_document', 'payment_receipt', 'other');--> statement-breakpoint
CREATE TYPE "app"."account_status" AS ENUM('active', 'frozen', 'closed');--> statement-breakpoint
CREATE TYPE "app"."identity_document_type" AS ENUM('national_id', 'passport', 'other');--> statement-breakpoint
CREATE TYPE "app"."kyc_status" AS ENUM('unverified', 'pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TYPE "app"."limit_period" AS ENUM('day', 'week', 'month');--> statement-breakpoint
CREATE TYPE "app"."official_source_type" AS ENUM('dnlq_lottery', 'dnlq_quiniela', 'other_authorized');--> statement-breakpoint
CREATE TYPE "app"."prize_status" AS ENUM('draft', 'verified', 'reserved', 'delivered', 'cancelled');--> statement-breakpoint
CREATE TYPE "app"."raffle_status" AS ENUM('draft', 'under_review', 'approved', 'published', 'sales_open', 'sales_closed', 'awaiting_official_result', 'result_validated', 'awarded', 'fulfilment_in_progress', 'closed', 'cancelled');--> statement-breakpoint
CREATE TYPE "app"."order_status" AS ENUM('draft', 'pending_payment', 'paid', 'expired', 'cancelled', 'refunded', 'disputed');--> statement-breakpoint
CREATE TYPE "app"."ticket_status" AS ENUM('available', 'reserved', 'pending_payment', 'issued', 'eligible', 'winner', 'not_winner', 'voided', 'refunded', 'disputed');--> statement-breakpoint
CREATE TYPE "app"."declaration_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "app"."offline_payment_method" AS ENUM('redpagos', 'abitab', 'bank_transfer', 'oca', 'prex');--> statement-breakpoint
CREATE TYPE "app"."payment_provider" AS ENUM('simulated', 'mercado_pago', 'manual', 'handy', 'plexo', 'getnet', 'dlocal', 'other');--> statement-breakpoint
CREATE TYPE "app"."payment_status" AS ENUM('created', 'pending', 'approved', 'rejected', 'cancelled', 'refunded', 'chargeback', 'disputed');--> statement-breakpoint
CREATE TYPE "app"."statement_import_status" AS ENUM('processed', 'failed');--> statement-breakpoint
CREATE TYPE "app"."statement_line_status" AS ENUM('auto_matched', 'partial_match', 'confirmed', 'rejected', 'unidentified', 'duplicate');--> statement-breakpoint
CREATE TYPE "app"."award_status" AS ENUM('pending_review', 'confirmed', 'announced', 'claimed', 'forfeited', 'resorted', 'cancelled');--> statement-breakpoint
CREATE TYPE "app"."evidence_type" AS ENUM('official_html', 'official_pdf', 'official_api_response', 'screenshot', 'notarial_record', 'other');--> statement-breakpoint
CREATE TYPE "app"."fulfilment_status" AS ENUM('claimed', 'dispatched', 'delivered');--> statement-breakpoint
CREATE TABLE "app"."organization_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "app"."membership_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"legal_name" varchar(255) NOT NULL,
	"trade_name" varchar(255) DEFAULT '' NOT NULL,
	"organization_type" "app"."organization_type" NOT NULL,
	"status" "app"."organization_status" DEFAULT 'pending' NOT NULL,
	"country_code" char(2) DEFAULT 'UY' NOT NULL,
	"tax_identifier" varchar(32) DEFAULT '' NOT NULL,
	"legal_address" text NOT NULL,
	"contact_email" varchar(254) NOT NULL,
	"contact_phone" varchar(64) DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."staff_members" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"role" "app"."staff_role" DEFAULT 'staff' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "app"."compliance_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" "app"."alert_kind" NOT NULL,
	"status" "app"."alert_status" DEFAULT 'open' NOT NULL,
	"user_id" uuid,
	"order_id" uuid,
	"currency" char(3) DEFAULT '' NOT NULL,
	"amount" numeric(16, 2),
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"resolution_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."compliance_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"owner_organization_id" uuid,
	"owner_user_id" uuid,
	"document_type" "app"."document_type" NOT NULL,
	"filename" varchar(512) NOT NULL,
	"content_type" varchar(128) NOT NULL,
	"size_bytes" bigint NOT NULL,
	"storage_key" varchar(1024) NOT NULL,
	"storage_version_id" varchar(512) DEFAULT '' NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"issued_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"verified_by" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "compliance_documents_storageKey_unique" UNIQUE("storage_key"),
	CONSTRAINT "ck_compliance_document_size_positive" CHECK ("app"."compliance_documents"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."player_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(254) DEFAULT '' NOT NULL,
	"full_name" varchar(255) DEFAULT '' NOT NULL,
	"phone" varchar(32) DEFAULT '' NOT NULL,
	"date_of_birth" date,
	"country_code" char(2) DEFAULT 'UY' NOT NULL,
	"account_status" "app"."account_status" DEFAULT 'active' NOT NULL,
	"status_reason" text DEFAULT '' NOT NULL,
	"kyc_status" "app"."kyc_status" DEFAULT 'unverified' NOT NULL,
	"identity_document_type" "app"."identity_document_type",
	"identity_document_number" text DEFAULT '' NOT NULL,
	"identity_document_hash" varchar(64),
	"identity_document_id" uuid,
	"kyc_submitted_at" timestamp with time zone,
	"kyc_reviewed_at" timestamp with time zone,
	"kyc_reviewed_by" uuid,
	"kyc_rejection_reason" text DEFAULT '' NOT NULL,
	"terms_version_accepted" varchar(32) DEFAULT '' NOT NULL,
	"terms_accepted_at" timestamp with time zone,
	"privacy_version_accepted" varchar(32) DEFAULT '' NOT NULL,
	"privacy_accepted_at" timestamp with time zone,
	"marketing_consent" boolean DEFAULT false NOT NULL,
	"marketing_consent_at" timestamp with time zone,
	"erasure_requested_at" timestamp with time zone,
	"anonymized_at" timestamp with time zone,
	CONSTRAINT "player_profiles_userId_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "app"."self_exclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"reason" varchar(255) DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."spending_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"period" "app"."limit_period" NOT NULL,
	"currency" char(3) NOT NULL,
	"amount" numeric(14, 2),
	"effective_from" timestamp with time zone NOT NULL,
	"superseded_at" timestamp with time zone,
	CONSTRAINT "ck_spending_limit_amount_positive" CHECK ("app"."spending_limits"."amount" is null or "app"."spending_limits"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."draw_rule_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"raffle_id" uuid NOT NULL,
	"version" smallint NOT NULL,
	"official_source_type" "app"."official_source_type" NOT NULL,
	"official_source_name" varchar(255) NOT NULL,
	"official_source_url" varchar(2048) NOT NULL,
	"draw_identifier" varchar(255) NOT NULL,
	"scheduled_draw_at" timestamp with time zone NOT NULL,
	"source_field" varchar(128) NOT NULL,
	"matching_method" varchar(64) DEFAULT 'exact' NOT NULL,
	"rule_definition" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"unsold_winning_number_policy" varchar(128) NOT NULL,
	"rule_sha256" varchar(64) NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	CONSTRAINT "draw_rule_versions_ruleSha256_unique" UNIQUE("rule_sha256")
);
--> statement-breakpoint
CREATE TABLE "app"."prizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"raffle_id" uuid NOT NULL,
	"position" smallint DEFAULT 1 NOT NULL,
	"status" "app"."prize_status" DEFAULT 'draft' NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"brand" varchar(128) DEFAULT '' NOT NULL,
	"model" varchar(128) DEFAULT '' NOT NULL,
	"serial_number" varchar(128) DEFAULT '' NOT NULL,
	"market_value_amount" numeric(14, 2) NOT NULL,
	"market_value_currency" char(3) DEFAULT 'UYU' NOT NULL,
	"valuation_date" date NOT NULL,
	"owner_organization_id" uuid NOT NULL,
	"delivery_responsible_id" uuid NOT NULL,
	"delivery_countries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"delivery_location_description" text NOT NULL,
	"delivery_deadline_days" smallint NOT NULL,
	"image_url" varchar(1024) DEFAULT '' NOT NULL,
	"ownership_document_id" uuid,
	"valuation_document_id" uuid,
	"delivery_commitment_document_id" uuid,
	CONSTRAINT "ck_prize_market_value_positive" CHECK ("app"."prizes"."market_value_amount" > 0),
	CONSTRAINT "ck_prize_delivery_deadline_positive" CHECK ("app"."prizes"."delivery_deadline_days" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."raffles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"operator_id" uuid NOT NULL,
	"beneficiary_id" uuid NOT NULL,
	"public_slug" varchar(120) NOT NULL,
	"public_name" varchar(255) NOT NULL,
	"internal_reference" varchar(64) NOT NULL,
	"public_description" text NOT NULL,
	"status" "app"."raffle_status" DEFAULT 'draft' NOT NULL,
	"currency" char(3) DEFAULT 'UYU' NOT NULL,
	"ticket_price" numeric(14, 2) NOT NULL,
	"total_ticket_capacity" integer NOT NULL,
	"ticket_digits" smallint NOT NULL,
	"sales_open_at" timestamp with time zone,
	"sales_close_at" timestamp with time zone,
	"official_draw_at" timestamp with time zone NOT NULL,
	"timezone_name" varchar(64) DEFAULT 'America/Montevideo' NOT NULL,
	"allowed_delivery_countries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"legal_terms_version" integer DEFAULT 1 NOT NULL,
	"legal_terms_sha256" varchar(64) DEFAULT '' NOT NULL,
	"legal_terms_document_id" uuid,
	"regulatory_reference" varchar(255) DEFAULT '' NOT NULL,
	"regulatory_document_id" uuid,
	"published_at" timestamp with time zone,
	"sales_closed_at" timestamp with time zone,
	"immutable_config_hash" varchar(64) DEFAULT '' NOT NULL,
	CONSTRAINT "raffles_publicSlug_unique" UNIQUE("public_slug"),
	CONSTRAINT "raffles_internalReference_unique" UNIQUE("internal_reference"),
	CONSTRAINT "ck_raffle_ticket_price_positive" CHECK ("app"."raffles"."ticket_price" > 0),
	CONSTRAINT "ck_raffle_ticket_capacity_positive" CHECK ("app"."raffles"."total_ticket_capacity" > 0),
	CONSTRAINT "ck_raffle_ticket_digits_range" CHECK ("app"."raffles"."ticket_digits" between 1 and 18),
	CONSTRAINT "ck_raffle_capacity_fits_digits" CHECK ("app"."raffles"."total_ticket_capacity"::numeric <= power(10::numeric, "app"."raffles"."ticket_digits")),
	CONSTRAINT "ck_raffle_sales_window_valid" CHECK ("app"."raffles"."sales_close_at" is null or "app"."raffles"."sales_open_at" is null or "app"."raffles"."sales_close_at" > "app"."raffles"."sales_open_at")
);
--> statement-breakpoint
CREATE TABLE "app"."orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"public_reference" varchar(48) NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"status" "app"."order_status" DEFAULT 'draft' NOT NULL,
	"currency" char(3) DEFAULT 'UYU' NOT NULL,
	"subtotal_amount" numeric(14, 2) NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"ticket_count" smallint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"buyer_email_snapshot" varchar(254) NOT NULL,
	"buyer_full_name_snapshot" varchar(255) DEFAULT '' NOT NULL,
	"buyer_country_code_snapshot" varchar(2) DEFAULT '' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "orders_publicReference_unique" UNIQUE("public_reference"),
	CONSTRAINT "orders_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ck_order_total_positive" CHECK ("app"."orders"."total_amount" > 0),
	CONSTRAINT "ck_order_ticket_count_positive" CHECK ("app"."orders"."ticket_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"number" varchar(18) NOT NULL,
	"normalized_number" varchar(18) NOT NULL,
	"status" "app"."ticket_status" DEFAULT 'available' NOT NULL,
	"owner_id" uuid,
	"order_id" uuid,
	"reserved_until" timestamp with time zone,
	"issued_at" timestamp with time zone,
	"eligibility_confirmed_at" timestamp with time zone,
	"public_verification_code" varchar(64) NOT NULL,
	CONSTRAINT "tickets_publicVerificationCode_unique" UNIQUE("public_verification_code"),
	CONSTRAINT "ck_ticket_status_owner_order_consistency" CHECK (("app"."tickets"."status" in ('available', 'reserved') and "app"."tickets"."owner_id" is null and "app"."tickets"."order_id" is null)
				or ("app"."tickets"."status" not in ('available', 'reserved') and "app"."tickets"."order_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "app"."payment_declarations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"method" "app"."offline_payment_method" NOT NULL,
	"declared_reference" varchar(128) NOT NULL,
	"normalized_reference" varchar(128) NOT NULL,
	"declared_amount" numeric(14, 2) NOT NULL,
	"declared_paid_on" date NOT NULL,
	"payer_phone" varchar(32) DEFAULT '' NOT NULL,
	"receipt_document_id" uuid,
	"status" "app"."declaration_status" DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"rejection_reason" text DEFAULT '' NOT NULL,
	"statement_line_id" uuid
);
--> statement-breakpoint
CREATE TABLE "app"."payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" "app"."payment_provider" NOT NULL,
	"provider_event_id" varchar(255) NOT NULL,
	"event_type" varchar(255) NOT NULL,
	"signature_valid" boolean DEFAULT false NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"processing_error" text DEFAULT '' NOT NULL,
	"headers_redacted" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload_sha256" varchar(64) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" uuid NOT NULL,
	"provider" "app"."payment_provider" NOT NULL,
	"offline_method" "app"."offline_payment_method",
	"provider_payment_id" varchar(255) DEFAULT '' NOT NULL,
	"provider_checkout_id" varchar(255) DEFAULT '' NOT NULL,
	"provider_customer_id" varchar(255) DEFAULT '' NOT NULL,
	"status" "app"."payment_status" DEFAULT 'created' NOT NULL,
	"currency" char(3) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"initiated_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"reconciled_by" uuid,
	"payment_method_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"provider_response_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "ck_payment_amount_positive" CHECK ("app"."payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "app"."statement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"method" "app"."offline_payment_method" NOT NULL,
	"filename" varchar(512) NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"imported_by" uuid NOT NULL,
	"column_mapping" jsonb NOT NULL,
	"status" "app"."statement_import_status" DEFAULT 'processed' NOT NULL,
	"line_count" integer DEFAULT 0 NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "statement_imports_sha256_unique" UNIQUE("sha256")
);
--> statement-breakpoint
CREATE TABLE "app"."statement_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"import_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"reference" varchar(128) NOT NULL,
	"normalized_reference" varchar(128) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"currency" char(3) NOT NULL,
	"paid_on" date NOT NULL,
	"payer_document_hash" varchar(64),
	"raw" jsonb NOT NULL,
	"status" "app"."statement_line_status" NOT NULL,
	"matched_declaration_id" uuid,
	"match_notes" text DEFAULT '' NOT NULL,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"ledger_transaction_id" uuid
);
--> statement-breakpoint
CREATE TABLE "app"."awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"prize_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"official_result_id" uuid NOT NULL,
	"eligibility_manifest_id" uuid NOT NULL,
	"status" "app"."award_status" DEFAULT 'pending_review' NOT NULL,
	"adjudication_payload" jsonb NOT NULL,
	"adjudication_sha256" varchar(64) NOT NULL,
	"adjudicator_version" varchar(128) NOT NULL,
	"calculated_at" timestamp with time zone NOT NULL,
	"calculated_by" uuid,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"announced_at" timestamp with time zone,
	"claim_deadline_at" timestamp with time zone NOT NULL,
	CONSTRAINT "awards_prizeId_unique" UNIQUE("prize_id"),
	CONSTRAINT "awards_adjudicationSha256_unique" UNIQUE("adjudication_sha256")
);
--> statement-breakpoint
CREATE TABLE "app"."eligibility_manifests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"ticket_count" integer NOT NULL,
	"storage_key" varchar(1024) NOT NULL,
	"storage_version_id" varchar(512) DEFAULT '' NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"generator_version" varchar(128) NOT NULL,
	CONSTRAINT "eligibility_manifests_raffleId_unique" UNIQUE("raffle_id"),
	CONSTRAINT "eligibility_manifests_storageKey_unique" UNIQUE("storage_key"),
	CONSTRAINT "eligibility_manifests_sha256_unique" UNIQUE("sha256")
);
--> statement-breakpoint
CREATE TABLE "app"."official_result_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"evidence_type" "app"."evidence_type" NOT NULL,
	"source_url" varchar(2048) DEFAULT '' NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"storage_key" varchar(1024) NOT NULL,
	"storage_version_id" varchar(512) DEFAULT '' NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"content_type" varchar(128) NOT NULL,
	"size_bytes" bigint NOT NULL,
	"http_status_code" smallint,
	"http_etag" varchar(255) DEFAULT '' NOT NULL,
	"uploaded_by" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "official_result_evidence_storageKey_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "app"."official_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raffle_id" uuid NOT NULL,
	"draw_rule_id" uuid NOT NULL,
	"evidence_id" uuid,
	"raw_value" varchar(255) NOT NULL,
	"normalized_value" varchar(255) NOT NULL,
	"extraction_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"parser_version" varchar(128) NOT NULL,
	"result_sha256" varchar(64) NOT NULL,
	"extracted_at" timestamp with time zone NOT NULL,
	"ingested_by" uuid,
	"independently_verified_at" timestamp with time zone,
	"independently_verified_by" uuid,
	"is_validated" boolean DEFAULT false NOT NULL,
	"validated_at" timestamp with time zone,
	"validated_by" uuid,
	CONSTRAINT "official_results_raffleId_unique" UNIQUE("raffle_id"),
	CONSTRAINT "official_results_resultSha256_unique" UNIQUE("result_sha256")
);
--> statement-breakpoint
CREATE TABLE "app"."prize_fulfilments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"award_id" uuid NOT NULL,
	"claimant_id" uuid NOT NULL,
	"status" "app"."fulfilment_status" DEFAULT 'claimed' NOT NULL,
	"delivery_country" char(2) NOT NULL,
	"recipient_name" text NOT NULL,
	"delivery_address" text NOT NULL,
	"contact_phone" text NOT NULL,
	"identity_document_id" uuid NOT NULL,
	"receipt_verified_at" timestamp with time zone,
	"receipt_verified_by" uuid,
	"carrier_name" varchar(128) DEFAULT '' NOT NULL,
	"tracking_number" varchar(255) DEFAULT '' NOT NULL,
	"customs_document_id" uuid,
	"proof_of_delivery_document_id" uuid,
	"claimed_at" timestamp with time zone NOT NULL,
	"dispatched_at" timestamp with time zone,
	"dispatched_by" uuid,
	"delivered_at" timestamp with time zone,
	"delivered_by" uuid,
	CONSTRAINT "prize_fulfilments_awardId_unique" UNIQUE("award_id")
);
--> statement-breakpoint
CREATE TABLE "app"."rate_limit_counters" (
	"scope" varchar(32) NOT NULL,
	"key" varchar(128) NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limit_counters_scope_key_window_start_pk" PRIMARY KEY("scope","key","window_start")
);
--> statement-breakpoint
ALTER TABLE "app"."organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."compliance_documents" ADD CONSTRAINT "compliance_documents_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."player_profiles" ADD CONSTRAINT "player_profiles_identity_document_id_compliance_documents_id_fk" FOREIGN KEY ("identity_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."draw_rule_versions" ADD CONSTRAINT "draw_rule_versions_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_delivery_responsible_id_organizations_id_fk" FOREIGN KEY ("delivery_responsible_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_ownership_document_id_compliance_documents_id_fk" FOREIGN KEY ("ownership_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_valuation_document_id_compliance_documents_id_fk" FOREIGN KEY ("valuation_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prizes" ADD CONSTRAINT "prizes_delivery_commitment_document_id_compliance_documents_id_fk" FOREIGN KEY ("delivery_commitment_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."raffles" ADD CONSTRAINT "raffles_operator_id_organizations_id_fk" FOREIGN KEY ("operator_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."raffles" ADD CONSTRAINT "raffles_beneficiary_id_organizations_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."raffles" ADD CONSTRAINT "raffles_legal_terms_document_id_compliance_documents_id_fk" FOREIGN KEY ("legal_terms_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."raffles" ADD CONSTRAINT "raffles_regulatory_document_id_compliance_documents_id_fk" FOREIGN KEY ("regulatory_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."tickets" ADD CONSTRAINT "tickets_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."tickets" ADD CONSTRAINT "tickets_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "app"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment_declarations" ADD CONSTRAINT "payment_declarations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "app"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment_declarations" ADD CONSTRAINT "payment_declarations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "app"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payment_declarations" ADD CONSTRAINT "payment_declarations_receipt_document_id_compliance_documents_id_fk" FOREIGN KEY ("receipt_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "app"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."statement_lines" ADD CONSTRAINT "statement_lines_import_id_statement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "app"."statement_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."statement_lines" ADD CONSTRAINT "statement_lines_matched_declaration_id_payment_declarations_id_fk" FOREIGN KEY ("matched_declaration_id") REFERENCES "app"."payment_declarations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."awards" ADD CONSTRAINT "awards_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."awards" ADD CONSTRAINT "awards_prize_id_prizes_id_fk" FOREIGN KEY ("prize_id") REFERENCES "app"."prizes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."awards" ADD CONSTRAINT "awards_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "app"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."awards" ADD CONSTRAINT "awards_official_result_id_official_results_id_fk" FOREIGN KEY ("official_result_id") REFERENCES "app"."official_results"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."awards" ADD CONSTRAINT "awards_eligibility_manifest_id_eligibility_manifests_id_fk" FOREIGN KEY ("eligibility_manifest_id") REFERENCES "app"."eligibility_manifests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."eligibility_manifests" ADD CONSTRAINT "eligibility_manifests_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."official_result_evidence" ADD CONSTRAINT "official_result_evidence_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."official_results" ADD CONSTRAINT "official_results_raffle_id_raffles_id_fk" FOREIGN KEY ("raffle_id") REFERENCES "app"."raffles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."official_results" ADD CONSTRAINT "official_results_draw_rule_id_draw_rule_versions_id_fk" FOREIGN KEY ("draw_rule_id") REFERENCES "app"."draw_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."official_results" ADD CONSTRAINT "official_results_evidence_id_official_result_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "app"."official_result_evidence"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prize_fulfilments" ADD CONSTRAINT "prize_fulfilments_award_id_awards_id_fk" FOREIGN KEY ("award_id") REFERENCES "app"."awards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prize_fulfilments" ADD CONSTRAINT "prize_fulfilments_identity_document_id_compliance_documents_id_fk" FOREIGN KEY ("identity_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prize_fulfilments" ADD CONSTRAINT "prize_fulfilments_customs_document_id_compliance_documents_id_fk" FOREIGN KEY ("customs_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."prize_fulfilments" ADD CONSTRAINT "prize_fulfilments_proof_of_delivery_document_id_compliance_documents_id_fk" FOREIGN KEY ("proof_of_delivery_document_id") REFERENCES "app"."compliance_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_organization_membership_role" ON "app"."organization_memberships" USING btree ("organization_id","user_id","role");--> statement-breakpoint
CREATE INDEX "organization_memberships_organization_id_is_active_index" ON "app"."organization_memberships" USING btree ("organization_id","is_active");--> statement-breakpoint
CREATE INDEX "organization_memberships_user_id_is_active_index" ON "app"."organization_memberships" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_organization_country_tax_identifier" ON "app"."organizations" USING btree ("country_code","tax_identifier") WHERE "app"."organizations"."tax_identifier" <> '';--> statement-breakpoint
CREATE INDEX "organizations_organization_type_status_index" ON "app"."organizations" USING btree ("organization_type","status");--> statement-breakpoint
CREATE INDEX "compliance_alerts_kind_index" ON "app"."compliance_alerts" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "compliance_alerts_status_index" ON "app"."compliance_alerts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "compliance_alerts_user_id_kind_status_index" ON "app"."compliance_alerts" USING btree ("user_id","kind","status");--> statement-breakpoint
CREATE INDEX "compliance_alerts_created_at_index" ON "app"."compliance_alerts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "compliance_documents_owner_organization_id_document_type_index" ON "app"."compliance_documents" USING btree ("owner_organization_id","document_type");--> statement-breakpoint
CREATE INDEX "compliance_documents_owner_user_id_document_type_index" ON "app"."compliance_documents" USING btree ("owner_user_id","document_type");--> statement-breakpoint
CREATE INDEX "compliance_documents_expires_at_index" ON "app"."compliance_documents" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "compliance_documents_sha256_index" ON "app"."compliance_documents" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "player_profiles_account_status_index" ON "app"."player_profiles" USING btree ("account_status");--> statement-breakpoint
CREATE INDEX "player_profiles_kyc_status_index" ON "app"."player_profiles" USING btree ("kyc_status");--> statement-breakpoint
CREATE INDEX "player_profiles_identity_document_hash_index" ON "app"."player_profiles" USING btree ("identity_document_hash");--> statement-breakpoint
CREATE INDEX "self_exclusions_user_id_starts_at_index" ON "app"."self_exclusions" USING btree ("user_id","starts_at");--> statement-breakpoint
CREATE INDEX "spending_limits_user_id_currency_period_effective_from_index" ON "app"."spending_limits" USING btree ("user_id","currency","period","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_draw_rule_raffle_version" ON "app"."draw_rule_versions" USING btree ("raffle_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_one_active_draw_rule_per_raffle" ON "app"."draw_rule_versions" USING btree ("raffle_id") WHERE "app"."draw_rule_versions"."is_active";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_prize_raffle_position" ON "app"."prizes" USING btree ("raffle_id","position");--> statement-breakpoint
CREATE INDEX "raffles_status_sales_open_at_index" ON "app"."raffles" USING btree ("status","sales_open_at");--> statement-breakpoint
CREATE INDEX "raffles_operator_id_status_index" ON "app"."raffles" USING btree ("operator_id","status");--> statement-breakpoint
CREATE INDEX "raffles_beneficiary_id_status_index" ON "app"."raffles" USING btree ("beneficiary_id","status");--> statement-breakpoint
CREATE INDEX "orders_raffle_id_status_created_at_index" ON "app"."orders" USING btree ("raffle_id","status","created_at");--> statement-breakpoint
CREATE INDEX "orders_buyer_id_created_at_index" ON "app"."orders" USING btree ("buyer_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_expires_at_status_index" ON "app"."orders" USING btree ("expires_at","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_ticket_raffle_number_taken" ON "app"."tickets" USING btree ("raffle_id","normalized_number") WHERE "app"."tickets"."status" not in ('available', 'voided', 'refunded');--> statement-breakpoint
CREATE INDEX "tickets_raffle_id_status_normalized_number_index" ON "app"."tickets" USING btree ("raffle_id","status","normalized_number");--> statement-breakpoint
CREATE INDEX "tickets_owner_id_status_index" ON "app"."tickets" USING btree ("owner_id","status");--> statement-breakpoint
CREATE INDEX "tickets_order_id_index" ON "app"."tickets" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payment_declaration_reference" ON "app"."payment_declarations" USING btree ("method","normalized_reference");--> statement-breakpoint
CREATE INDEX "payment_declarations_status_created_at_index" ON "app"."payment_declarations" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payment_declarations_order_id_index" ON "app"."payment_declarations" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_webhook_provider_event" ON "app"."payment_webhook_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_provider_processed_at_index" ON "app"."payment_webhook_events" USING btree ("provider","processed_at");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_payload_sha256_index" ON "app"."payment_webhook_events" USING btree ("payload_sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_payment_provider_provider_payment_id" ON "app"."payments" USING btree ("provider","provider_payment_id") WHERE "app"."payments"."provider_payment_id" <> '';--> statement-breakpoint
CREATE INDEX "payments_order_id_status_index" ON "app"."payments" USING btree ("order_id","status");--> statement-breakpoint
CREATE INDEX "payments_provider_status_created_at_index" ON "app"."payments" USING btree ("provider","status","created_at");--> statement-breakpoint
CREATE INDEX "statement_imports_created_at_index" ON "app"."statement_imports" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_statement_line_number" ON "app"."statement_lines" USING btree ("import_id","line_number");--> statement-breakpoint
CREATE INDEX "statement_lines_status_index" ON "app"."statement_lines" USING btree ("status");--> statement-breakpoint
CREATE INDEX "statement_lines_normalized_reference_index" ON "app"."statement_lines" USING btree ("normalized_reference");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_award_raffle_ticket" ON "app"."awards" USING btree ("raffle_id","ticket_id");--> statement-breakpoint
CREATE INDEX "official_result_evidence_raffle_id_index" ON "app"."official_result_evidence" USING btree ("raffle_id");--> statement-breakpoint
CREATE INDEX "official_result_evidence_sha256_index" ON "app"."official_result_evidence" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "official_results_is_validated_extracted_at_index" ON "app"."official_results" USING btree ("is_validated","extracted_at");