/** Official results with evidence, the eligibility manifest and awards. */
import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	smallint,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, id, timestamps } from './columns';
import { drawRuleVersions, prizes, raffles } from './raffles';
import { tickets } from './ticketing';

export const evidenceType = appSchema.enum('evidence_type', [
	'official_html',
	'official_pdf',
	'official_api_response',
	'screenshot',
	'notarial_record',
	'other'
]);

/** Immutable. */
export const officialResultEvidence = appSchema.table(
	'official_result_evidence',
	{
		id: id(),
		createdAt: createdAt(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		evidenceType: evidenceType().notNull(),
		sourceUrl: varchar({ length: 2048 }).notNull().default(''),
		capturedAt: timestamp({ withTimezone: true }).notNull(),
		storageKey: varchar({ length: 1024 }).notNull().unique(),
		storageVersionId: varchar({ length: 512 }).notNull().default(''),
		sha256: varchar({ length: 64 }).notNull(),
		contentType: varchar({ length: 128 }).notNull(),
		sizeBytes: bigint({ mode: 'number' }).notNull(),
		httpStatusCode: smallint(),
		httpEtag: varchar({ length: 255 }).notNull().default(''),
		uploadedBy: uuid(),
		metadata: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`)
	},
	(table) => [index().on(table.raffleId), index().on(table.sha256)]
);

export const officialResults = appSchema.table(
	'official_results',
	{
		id: id(),
		...timestamps(),
		raffleId: uuid()
			.notNull()
			.unique()
			.references(() => raffles.id),
		drawRuleId: uuid()
			.notNull()
			.references(() => drawRuleVersions.id),
		evidenceId: uuid().references(() => officialResultEvidence.id),
		rawValue: varchar({ length: 255 }).notNull(),
		normalizedValue: varchar({ length: 255 }).notNull(),
		extractionMetadata: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		parserVersion: varchar({ length: 128 }).notNull(),
		resultSha256: varchar({ length: 64 }).notNull().unique(),
		extractedAt: timestamp({ withTimezone: true }).notNull(),
		ingestedBy: uuid(),
		independentlyVerifiedAt: timestamp({ withTimezone: true }),
		independentlyVerifiedBy: uuid(),
		isValidated: boolean().notNull().default(false),
		validatedAt: timestamp({ withTimezone: true }),
		validatedBy: uuid()
	},
	(table) => [index().on(table.isValidated, table.extractedAt)]
);

/** Immutable. Written when sales close; its file lives in the private `manifests` bucket. */
export const eligibilityManifests = appSchema.table('eligibility_manifests', {
	id: id(),
	createdAt: createdAt(),
	raffleId: uuid()
		.notNull()
		.unique()
		.references(() => raffles.id),
	ticketCount: integer().notNull(),
	storageKey: varchar({ length: 1024 }).notNull().unique(),
	storageVersionId: varchar({ length: 512 }).notNull().default(''),
	sha256: varchar({ length: 64 }).notNull().unique(),
	generatedAt: timestamp({ withTimezone: true }).notNull(),
	generatorVersion: varchar({ length: 128 }).notNull()
});

export const awardStatuses = [
	'pending_review',
	'confirmed',
	'announced',
	'claimed',
	'forfeited',
	'resorted',
	'cancelled'
] as const;
export type AwardStatus = (typeof awardStatuses)[number];
export const awardStatus = appSchema.enum('award_status', awardStatuses);

export const awards = appSchema.table(
	'awards',
	{
		id: id(),
		...timestamps(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		prizeId: uuid()
			.notNull()
			.unique()
			.references(() => prizes.id),
		ticketId: uuid()
			.notNull()
			.references(() => tickets.id),
		officialResultId: uuid()
			.notNull()
			.references(() => officialResults.id),
		eligibilityManifestId: uuid()
			.notNull()
			.references(() => eligibilityManifests.id),
		status: awardStatus().notNull().default('pending_review'),
		adjudicationPayload: jsonb().$type<Record<string, unknown>>().notNull(),
		adjudicationSha256: varchar({ length: 64 }).notNull().unique(),
		adjudicatorVersion: varchar({ length: 128 }).notNull(),
		calculatedAt: timestamp({ withTimezone: true }).notNull(),
		calculatedBy: uuid(),
		reviewedAt: timestamp({ withTimezone: true }),
		reviewedBy: uuid(),
		announcedAt: timestamp({ withTimezone: true }),
		claimDeadlineAt: timestamp({ withTimezone: true }).notNull()
	},
	(table) => [uniqueIndex('uq_award_raffle_ticket').on(table.raffleId, table.ticketId)]
);

export type OfficialResultEvidence = typeof officialResultEvidence.$inferSelect;
export type OfficialResult = typeof officialResults.$inferSelect;
export type EligibilityManifest = typeof eligibilityManifests.$inferSelect;
export type Award = typeof awards.$inferSelect;
