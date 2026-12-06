/**
 * Hash-chained audit trail. `audit_events` is append-only (a trigger blocks
 * UPDATE and DELETE, except redacting `ip_address` / `user_agent`, which are
 * outside the hash). `audit_chain_head` is the singleton tip of the chain:
 * locking it serialises writers so the chain can never fork.
 */
import { sql } from 'drizzle-orm';
import {
	bigint,
	index,
	inet,
	jsonb,
	smallint,
	timestamp,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, id } from './columns';

export const actorType = appSchema.enum('actor_type', ['user', 'system', 'provider', 'worker']);

export const auditChainHead = appSchema.table('audit_chain_head', {
	id: smallint().primaryKey().default(1),
	sequence: bigint({ mode: 'number' }).notNull().default(0),
	eventHash: varchar({ length: 64 }).notNull().default('')
});

export const auditEvents = appSchema.table(
	'audit_events',
	{
		id: id(),
		createdAt: createdAt(),
		sequence: bigint({ mode: 'number' }).notNull().unique(),
		organizationId: uuid(),
		raffleId: uuid(),
		actorUserId: uuid(),
		actorType: actorType().notNull(),
		action: varchar({ length: 128 }).notNull(),
		targetType: varchar({ length: 128 }).notNull(),
		targetId: uuid(),
		requestId: uuid(),
		ipAddress: inet(),
		userAgent: varchar({ length: 1024 }).notNull().default(''),
		payload: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		payloadSha256: varchar({ length: 64 }).notNull(),
		previousEventHash: varchar({ length: 64 }).notNull().default(''),
		eventHash: varchar({ length: 64 }).notNull().unique(),
		// Always written by the app with millisecond precision, so the ISO string that
		// goes into the hash survives the round trip through timestamptz.
		occurredAt: timestamp({ withTimezone: true }).notNull()
	},
	(table) => [
		index().on(table.action, table.occurredAt),
		index().on(table.raffleId, table.occurredAt),
		index().on(table.organizationId, table.occurredAt),
		index().on(table.targetType, table.targetId),
		index().on(table.requestId)
	]
);

export type AuditEvent = typeof auditEvents.$inferSelect;
