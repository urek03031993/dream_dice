/**
 * Fixed-window rate limiting in Postgres, because Vercel instances share no
 * memory. Scopes and rates mirror Django's DRF throttles.
 */
import { lt, sql } from 'drizzle-orm';
import type { Executor } from '../db/tx';
import { rateLimitCounters } from '../db/schema';
import { TooManyRequests } from '../common/errors';

export const RATE_LIMITS = {
	anon: 100,
	user: 1000,
	public_raffles: 120,
	checkout: 15,
	ticket_verification: 30,
	payment_webhook: 1000,
	registration: 10,
	login: 20,
	declaration: 30
} as const;
export type RateScope = keyof typeof RATE_LIMITS;

const WINDOW_MS = 60 * 60 * 1000;

/** Counts one hit; throws TooManyRequests once the scope's hourly limit is passed. */
export async function hit(executor: Executor, scope: RateScope, key: string, now = new Date()) {
	const windowStart = new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS);
	const [row] = await executor
		.insert(rateLimitCounters)
		.values({ scope, key: key.slice(0, 128), windowStart, count: 1 })
		.onConflictDoUpdate({
			target: [rateLimitCounters.scope, rateLimitCounters.key, rateLimitCounters.windowStart],
			set: { count: sql`${rateLimitCounters.count} + 1` }
		})
		.returning({ count: rateLimitCounters.count });
	if (row.count > RATE_LIMITS[scope]) {
		const retry = Math.ceil((windowStart.getTime() + WINDOW_MS - now.getTime()) / 1000);
		throw new TooManyRequests(retry);
	}
}

/** Housekeeping: drops windows older than a day (called by the daily cron). */
export async function pruneCounters(executor: Executor, now = new Date()) {
	await executor
		.delete(rateLimitCounters)
		.where(lt(rateLimitCounters.windowStart, new Date(now.getTime() - 24 * WINDOW_MS)));
}
