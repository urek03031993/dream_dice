/** Player identity, consent, KYC, spending limits and self-exclusion. */
import { sql } from 'drizzle-orm';
import {
	boolean,
	char,
	check,
	date,
	index,
	text,
	timestamp,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, encryptedText, id, money, timestamps } from './columns';
import { complianceDocuments } from './compliance';

export const kycStatus = appSchema.enum('kyc_status', [
	'unverified',
	'pending',
	'verified',
	'rejected'
]);
export const accountStatus = appSchema.enum('account_status', ['active', 'frozen', 'closed']);
export const identityDocumentType = appSchema.enum('identity_document_type', [
	'national_id',
	'passport',
	'other'
]);
export const limitPeriod = appSchema.enum('limit_period', ['day', 'week', 'month']);

export type KycStatus = (typeof kycStatus.enumValues)[number];
export type AccountStatus = (typeof accountStatus.enumValues)[number];
export type LimitPeriod = (typeof limitPeriod.enumValues)[number];

export const playerProfiles = appSchema.table(
	'player_profiles',
	{
		id: id(),
		...timestamps(),
		userId: uuid().notNull().unique(),
		email: varchar({ length: 254 }).notNull().default(''),
		fullName: varchar({ length: 255 }).notNull().default(''),
		phone: varchar({ length: 32 }).notNull().default(''),
		dateOfBirth: date({ mode: 'string' }),
		countryCode: char({ length: 2 }).notNull().default('UY'),
		accountStatus: accountStatus().notNull().default('active'),
		statusReason: text().notNull().default(''),

		kycStatus: kycStatus().notNull().default('unverified'),
		identityDocumentType: identityDocumentType(),
		identityDocumentNumber: encryptedText().notNull().default(''),
		/** HMAC of the normalised document number: lets offline receipts match without decrypting. */
		identityDocumentHash: varchar({ length: 64 }),
		identityDocumentId: uuid().references(() => complianceDocuments.id),
		kycSubmittedAt: timestamp({ withTimezone: true }),
		kycReviewedAt: timestamp({ withTimezone: true }),
		kycReviewedBy: uuid(),
		kycRejectionReason: text().notNull().default(''),

		termsVersionAccepted: varchar({ length: 32 }).notNull().default(''),
		termsAcceptedAt: timestamp({ withTimezone: true }),
		privacyVersionAccepted: varchar({ length: 32 }).notNull().default(''),
		privacyAcceptedAt: timestamp({ withTimezone: true }),
		marketingConsent: boolean().notNull().default(false),
		marketingConsentAt: timestamp({ withTimezone: true }),

		erasureRequestedAt: timestamp({ withTimezone: true }),
		anonymizedAt: timestamp({ withTimezone: true })
	},
	(table) => [
		index().on(table.accountStatus),
		index().on(table.kycStatus),
		index().on(table.identityDocumentHash)
	]
);

/**
 * One row per limit change. A change is effective from `effectiveFrom` until a
 * later effective row replaces it; `amount = null` removes the limit.
 */
export const spendingLimits = appSchema.table(
	'spending_limits',
	{
		id: id(),
		...timestamps(),
		userId: uuid().notNull(),
		period: limitPeriod().notNull(),
		currency: char({ length: 3 }).notNull(),
		amount: money(),
		effectiveFrom: timestamp({ withTimezone: true }).notNull(),
		supersededAt: timestamp({ withTimezone: true })
	},
	(table) => [
		check('ck_spending_limit_amount_positive', sql`${table.amount} is null or ${table.amount} > 0`),
		index().on(table.userId, table.currency, table.period, table.effectiveFrom)
	]
);

/** Immutable (trigger): cannot be edited or revoked, only extended by a new row. */
export const selfExclusions = appSchema.table(
	'self_exclusions',
	{
		id: id(),
		createdAt: createdAt(),
		userId: uuid().notNull(),
		startsAt: timestamp({ withTimezone: true }).notNull(),
		endsAt: timestamp({ withTimezone: true }),
		reason: varchar({ length: 255 }).notNull().default('')
	},
	(table) => [index().on(table.userId, table.startsAt)]
);

export type PlayerProfile = typeof playerProfiles.$inferSelect;
export type SpendingLimit = typeof spendingLimits.$inferSelect;
export type SelfExclusion = typeof selfExclusions.$inferSelect;
