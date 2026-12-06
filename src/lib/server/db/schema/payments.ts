/**
 * Payments, provider webhook events (immutable), and offline payments:
 * player declarations, imported statements and their reconciliation.
 */
import { sql } from 'drizzle-orm';
import {
	boolean,
	char,
	check,
	date,
	index,
	integer,
	jsonb,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, id, money, timestamps } from './columns';
import { complianceDocuments } from './compliance';
import { orders } from './ticketing';

export const paymentProviders = [
	'simulated',
	'mercado_pago',
	'manual',
	'handy',
	'plexo',
	'getnet',
	'dlocal',
	'other'
] as const;
export type PaymentProvider = (typeof paymentProviders)[number];
export const paymentProvider = appSchema.enum('payment_provider', paymentProviders);

export const paymentStatuses = [
	'created',
	'pending',
	'approved',
	'rejected',
	'cancelled',
	'refunded',
	'chargeback',
	'disputed'
] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];
export const paymentStatus = appSchema.enum('payment_status', paymentStatuses);

export const offlinePaymentMethods = [
	'redpagos',
	'abitab',
	'bank_transfer',
	'oca',
	'prex'
] as const;
export type OfflinePaymentMethod = (typeof offlinePaymentMethods)[number];
export const offlinePaymentMethod = appSchema.enum('offline_payment_method', offlinePaymentMethods);

export const payments = appSchema.table(
	'payments',
	{
		id: id(),
		...timestamps(),
		orderId: uuid()
			.notNull()
			.references(() => orders.id),
		provider: paymentProvider().notNull(),
		/** Offline payments only: how the player said they would pay. */
		offlineMethod: offlinePaymentMethod(),
		providerPaymentId: varchar({ length: 255 }).notNull().default(''),
		providerCheckoutId: varchar({ length: 255 }).notNull().default(''),
		providerCustomerId: varchar({ length: 255 }).notNull().default(''),
		status: paymentStatus().notNull().default('created'),
		currency: char({ length: 3 }).notNull(),
		amount: money().notNull(),
		initiatedAt: timestamp({ withTimezone: true }),
		approvedAt: timestamp({ withTimezone: true }),
		settledAt: timestamp({ withTimezone: true }),
		refundedAt: timestamp({ withTimezone: true }),
		/** Who approved a manual payment (separation of duties: never the buyer). */
		reconciledBy: uuid(),
		paymentMethodSnapshot: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		providerResponseSnapshot: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`)
	},
	(table) => [
		uniqueIndex('uq_payment_provider_provider_payment_id')
			.on(table.provider, table.providerPaymentId)
			.where(sql`${table.providerPaymentId} <> ''`),
		check('ck_payment_amount_positive', sql`${table.amount} > 0`),
		index().on(table.orderId, table.status),
		index().on(table.provider, table.status, table.createdAt)
	]
);

/** Immutable: the signed webhook is the provider's evidence, never the browser redirect. */
export const paymentWebhookEvents = appSchema.table(
	'payment_webhook_events',
	{
		id: id(),
		createdAt: createdAt(),
		provider: paymentProvider().notNull(),
		providerEventId: varchar({ length: 255 }).notNull(),
		eventType: varchar({ length: 255 }).notNull(),
		signatureValid: boolean().notNull().default(false),
		receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		processedAt: timestamp({ withTimezone: true }),
		processingError: text().notNull().default(''),
		headersRedacted: jsonb()
			.$type<Record<string, string>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		payload: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		payloadSha256: varchar({ length: 64 }).notNull()
	},
	(table) => [
		uniqueIndex('uq_webhook_provider_event').on(table.provider, table.providerEventId),
		index().on(table.provider, table.processedAt),
		index().on(table.payloadSha256)
	]
);

export const declarationStatus = appSchema.enum('declaration_status', [
	'pending',
	'approved',
	'rejected'
]);

/** What the player says they paid offline. A reference can be used only once per method. */
export const paymentDeclarations = appSchema.table(
	'payment_declarations',
	{
		id: id(),
		...timestamps(),
		orderId: uuid()
			.notNull()
			.references(() => orders.id),
		paymentId: uuid()
			.notNull()
			.references(() => payments.id),
		method: offlinePaymentMethod().notNull(),
		declaredReference: varchar({ length: 128 }).notNull(),
		normalizedReference: varchar({ length: 128 }).notNull(),
		declaredAmount: money().notNull(),
		declaredPaidOn: date({ mode: 'string' }).notNull(),
		payerPhone: varchar({ length: 32 }).notNull().default(''),
		receiptDocumentId: uuid().references(() => complianceDocuments.id),
		status: declarationStatus().notNull().default('pending'),
		reviewedBy: uuid(),
		reviewedAt: timestamp({ withTimezone: true }),
		rejectionReason: text().notNull().default(''),
		statementLineId: uuid()
	},
	(table) => [
		uniqueIndex('uq_payment_declaration_reference').on(table.method, table.normalizedReference),
		index().on(table.status, table.createdAt),
		index().on(table.orderId)
	]
);

export const statementImportStatus = appSchema.enum('statement_import_status', [
	'processed',
	'failed'
]);
export const statementLineStatus = appSchema.enum('statement_line_status', [
	'auto_matched',
	'partial_match',
	'confirmed',
	'rejected',
	'unidentified',
	'duplicate'
]);

/** A bank or collector statement uploaded by staff (CSV). */
export const statementImports = appSchema.table(
	'statement_imports',
	{
		id: id(),
		...timestamps(),
		method: offlinePaymentMethod().notNull(),
		filename: varchar({ length: 512 }).notNull(),
		sha256: varchar({ length: 64 }).notNull().unique(),
		importedBy: uuid().notNull(),
		columnMapping: jsonb().$type<Record<string, string>>().notNull(),
		status: statementImportStatus().notNull().default('processed'),
		lineCount: integer().notNull().default(0),
		summary: jsonb()
			.$type<Record<string, number>>()
			.notNull()
			.default(sql`'{}'::jsonb`)
	},
	(table) => [index().on(table.createdAt)]
);

export const statementLines = appSchema.table(
	'statement_lines',
	{
		id: id(),
		...timestamps(),
		importId: uuid()
			.notNull()
			.references(() => statementImports.id),
		lineNumber: integer().notNull(),
		reference: varchar({ length: 128 }).notNull(),
		normalizedReference: varchar({ length: 128 }).notNull(),
		amount: money().notNull(),
		currency: char({ length: 3 }).notNull(),
		paidOn: date({ mode: 'string' }).notNull(),
		payerDocumentHash: varchar({ length: 64 }),
		raw: jsonb().$type<Record<string, string>>().notNull(),
		status: statementLineStatus().notNull(),
		matchedDeclarationId: uuid().references(() => paymentDeclarations.id),
		matchNotes: text().notNull().default(''),
		confirmedBy: uuid(),
		confirmedAt: timestamp({ withTimezone: true }),
		ledgerTransactionId: uuid()
	},
	(table) => [
		uniqueIndex('uq_statement_line_number').on(table.importId, table.lineNumber),
		index().on(table.status),
		index().on(table.normalizedReference)
	]
);

export type Payment = typeof payments.$inferSelect;
export type PaymentWebhookEvent = typeof paymentWebhookEvents.$inferSelect;
export type PaymentDeclaration = typeof paymentDeclarations.$inferSelect;
export type StatementImport = typeof statementImports.$inferSelect;
export type StatementLine = typeof statementLines.$inferSelect;
