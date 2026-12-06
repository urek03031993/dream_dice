/** Operational tables: rate-limit counters shared by every Vercel instance. */
import { integer, primaryKey, timestamp, varchar } from 'drizzle-orm/pg-core';
import { appSchema } from './app';

export const rateLimitCounters = appSchema.table(
	'rate_limit_counters',
	{
		scope: varchar({ length: 32 }).notNull(),
		key: varchar({ length: 128 }).notNull(),
		windowStart: timestamp({ withTimezone: true }).notNull(),
		count: integer().notNull().default(0)
	},
	(table) => [primaryKey({ columns: [table.scope, table.key, table.windowStart] })]
);
