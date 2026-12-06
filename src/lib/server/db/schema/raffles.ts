/** Raffles, prizes and versioned draw rules. */
import { sql } from 'drizzle-orm';
import {
	boolean,
	char,
	check,
	date,
	index,
	integer,
	jsonb,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { id, money, timestamps } from './columns';
import { complianceDocuments } from './compliance';
import { organizations } from './organizations';

export const raffleStatuses = [
	'draft',
	'under_review',
	'approved',
	'published',
	'sales_open',
	'sales_closed',
	'awaiting_official_result',
	'result_validated',
	'awarded',
	'fulfilment_in_progress',
	'closed',
	'cancelled'
] as const;
export type RaffleStatus = (typeof raffleStatuses)[number];
export const raffleStatus = appSchema.enum('raffle_status', raffleStatuses);

export const officialSourceType = appSchema.enum('official_source_type', [
	'dnlq_lottery',
	'dnlq_quiniela',
	'other_authorized'
]);
export const prizeStatus = appSchema.enum('prize_status', [
	'draft',
	'verified',
	'reserved',
	'delivered',
	'cancelled'
]);

const actorStamps = () => ({ ...timestamps(), createdBy: uuid(), updatedBy: uuid() });

export const raffles = appSchema.table(
	'raffles',
	{
		id: id(),
		...actorStamps(),
		operatorId: uuid()
			.notNull()
			.references(() => organizations.id),
		beneficiaryId: uuid()
			.notNull()
			.references(() => organizations.id),
		publicSlug: varchar({ length: 120 }).notNull().unique(),
		publicName: varchar({ length: 255 }).notNull(),
		internalReference: varchar({ length: 64 }).notNull().unique(),
		publicDescription: text().notNull(),
		status: raffleStatus().notNull().default('draft'),
		currency: char({ length: 3 }).notNull().default('UYU'),
		ticketPrice: money().notNull(),
		totalTicketCapacity: integer().notNull(),
		ticketDigits: smallint().notNull(),
		salesOpenAt: timestamp({ withTimezone: true }),
		salesCloseAt: timestamp({ withTimezone: true }),
		officialDrawAt: timestamp({ withTimezone: true }).notNull(),
		timezoneName: varchar({ length: 64 }).notNull().default('America/Montevideo'),
		allowedDeliveryCountries: jsonb()
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		legalTermsVersion: integer().notNull().default(1),
		legalTermsSha256: varchar({ length: 64 }).notNull().default(''),
		legalTermsDocumentId: uuid().references(() => complianceDocuments.id),
		regulatoryReference: varchar({ length: 255 }).notNull().default(''),
		regulatoryDocumentId: uuid().references(() => complianceDocuments.id),
		publishedAt: timestamp({ withTimezone: true }),
		salesClosedAt: timestamp({ withTimezone: true }),
		immutableConfigHash: varchar({ length: 64 }).notNull().default('')
	},
	(table) => [
		check('ck_raffle_ticket_price_positive', sql`${table.ticketPrice} > 0`),
		check('ck_raffle_ticket_capacity_positive', sql`${table.totalTicketCapacity} > 0`),
		check('ck_raffle_ticket_digits_range', sql`${table.ticketDigits} between 1 and 18`),
		check(
			'ck_raffle_capacity_fits_digits',
			sql`${table.totalTicketCapacity}::numeric <= power(10::numeric, ${table.ticketDigits})`
		),
		check(
			'ck_raffle_sales_window_valid',
			sql`${table.salesCloseAt} is null or ${table.salesOpenAt} is null or ${table.salesCloseAt} > ${table.salesOpenAt}`
		),
		index().on(table.status, table.salesOpenAt),
		index().on(table.operatorId, table.status),
		index().on(table.beneficiaryId, table.status)
	]
);

export const prizes = appSchema.table(
	'prizes',
	{
		id: id(),
		...actorStamps(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		position: smallint().notNull().default(1),
		status: prizeStatus().notNull().default('draft'),
		title: varchar({ length: 255 }).notNull(),
		description: text().notNull(),
		brand: varchar({ length: 128 }).notNull().default(''),
		model: varchar({ length: 128 }).notNull().default(''),
		serialNumber: varchar({ length: 128 }).notNull().default(''),
		marketValueAmount: money().notNull(),
		marketValueCurrency: char({ length: 3 }).notNull().default('UYU'),
		valuationDate: date({ mode: 'string' }).notNull(),
		ownerOrganizationId: uuid()
			.notNull()
			.references(() => organizations.id),
		deliveryResponsibleId: uuid()
			.notNull()
			.references(() => organizations.id),
		deliveryCountries: jsonb()
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		deliveryLocationDescription: text().notNull(),
		deliveryDeadlineDays: smallint().notNull(),
		/** Public image URL for the landing (optional). */
		imageUrl: varchar({ length: 1024 }).notNull().default(''),
		ownershipDocumentId: uuid().references(() => complianceDocuments.id),
		valuationDocumentId: uuid().references(() => complianceDocuments.id),
		deliveryCommitmentDocumentId: uuid().references(() => complianceDocuments.id)
	},
	(table) => [
		uniqueIndex('uq_prize_raffle_position').on(table.raffleId, table.position),
		check('ck_prize_market_value_positive', sql`${table.marketValueAmount} > 0`),
		check('ck_prize_delivery_deadline_positive', sql`${table.deliveryDeadlineDays} >= 1`)
	]
);

/**
 * Created before publication and never edited afterwards (a trigger freezes a
 * rule once its raffle is published). A correction is a new version.
 */
export const drawRuleVersions = appSchema.table(
	'draw_rule_versions',
	{
		id: id(),
		...actorStamps(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		version: smallint().notNull(),
		officialSourceType: officialSourceType().notNull(),
		officialSourceName: varchar({ length: 255 }).notNull(),
		officialSourceUrl: varchar({ length: 2048 }).notNull(),
		drawIdentifier: varchar({ length: 255 }).notNull(),
		scheduledDrawAt: timestamp({ withTimezone: true }).notNull(),
		sourceField: varchar({ length: 128 }).notNull(),
		matchingMethod: varchar({ length: 64 }).notNull().default('exact'),
		ruleDefinition: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		unsoldWinningNumberPolicy: varchar({ length: 128 }).notNull(),
		ruleSha256: varchar({ length: 64 }).notNull().unique(),
		isActive: boolean().notNull().default(false)
	},
	(table) => [
		uniqueIndex('uq_draw_rule_raffle_version').on(table.raffleId, table.version),
		uniqueIndex('uq_one_active_draw_rule_per_raffle')
			.on(table.raffleId)
			.where(sql`${table.isActive}`)
	]
);

export type Raffle = typeof raffles.$inferSelect;
export type Prize = typeof prizes.$inferSelect;
export type DrawRuleVersion = typeof drawRuleVersions.$inferSelect;
