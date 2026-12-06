/** Compliance document metadata (binaries live in private Storage) and review alerts. */
import { sql } from 'drizzle-orm';
import {
	bigint,
	char,
	check,
	index,
	jsonb,
	numeric,
	text,
	timestamp,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, id, timestamps } from './columns';
import { organizations } from './organizations';

export const documentTypes = [
	'legal_representation',
	'tax_registration',
	'authorization',
	'terms_and_conditions',
	'prize_ownership',
	'prize_valuation',
	'delivery_commitment',
	'notarial_record',
	'identity_document',
	'delivery_receipt',
	'customs_document',
	'payment_receipt',
	'other'
] as const;
export type DocumentType = (typeof documentTypes)[number];
export const documentType = appSchema.enum('document_type', documentTypes);

export const complianceDocuments = appSchema.table(
	'compliance_documents',
	{
		id: id(),
		...timestamps(),
		createdBy: uuid(),
		updatedBy: uuid(),
		ownerOrganizationId: uuid().references(() => organizations.id),
		/** Player-owned documents (KYC, payment receipts). */
		ownerUserId: uuid(),
		documentType: documentType().notNull(),
		filename: varchar({ length: 512 }).notNull(),
		contentType: varchar({ length: 128 }).notNull(),
		sizeBytes: bigint({ mode: 'number' }).notNull(),
		/** `<bucket>/<path>` in Supabase Storage. Uploaded with overwrite disabled. */
		storageKey: varchar({ length: 1024 }).notNull().unique(),
		storageVersionId: varchar({ length: 512 }).notNull().default(''),
		sha256: varchar({ length: 64 }).notNull(),
		issuedAt: timestamp({ withTimezone: true }),
		expiresAt: timestamp({ withTimezone: true }),
		verifiedAt: timestamp({ withTimezone: true }),
		verifiedBy: uuid(),
		metadata: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`)
	},
	(table) => [
		check('ck_compliance_document_size_positive', sql`${table.sizeBytes} > 0`),
		index().on(table.ownerOrganizationId, table.documentType),
		index().on(table.ownerUserId, table.documentType),
		index().on(table.expiresAt),
		index().on(table.sha256)
	]
);

export const alertKinds = [
	'aml_single_transaction',
	'aml_rolling_volume',
	'refund_after_eligibility',
	'chargeback_after_eligibility',
	'duplicate_payment_reference',
	'unidentified_receipt'
] as const;
export type AlertKind = (typeof alertKinds)[number];
export const alertKind = appSchema.enum('alert_kind', alertKinds);
export const alertStatus = appSchema.enum('alert_status', ['open', 'dismissed', 'reported']);

export const complianceAlerts = appSchema.table(
	'compliance_alerts',
	{
		id: id(),
		createdAt: createdAt(),
		kind: alertKind().notNull(),
		status: alertStatus().notNull().default('open'),
		userId: uuid(),
		/** FK added in the ticketing migration (orders are declared later). */
		orderId: uuid(),
		currency: char({ length: 3 }).notNull().default(''),
		amount: numeric({ precision: 16, scale: 2 }),
		details: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		reviewedBy: uuid(),
		reviewedAt: timestamp({ withTimezone: true }),
		resolutionNote: text().notNull().default('')
	},
	(table) => [
		index().on(table.kind),
		index().on(table.status),
		index().on(table.userId, table.kind, table.status),
		index().on(table.createdAt)
	]
);

export type ComplianceDocument = typeof complianceDocuments.$inferSelect;
export type ComplianceAlert = typeof complianceAlerts.$inferSelect;
