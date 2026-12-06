/** Read models for the staff and operator panel (home indicators, audit, ledger views). */
import { and, desc, eq, gte, inArray, sql, sum } from 'drizzle-orm';
import type { Executor } from '../db/tx';
import {
	auditEvents,
	complianceAlerts,
	orders,
	paymentDeclarations,
	playerProfiles,
	raffles
} from '../db/schema';
import type { Actor } from './types';

export async function homeIndicators(executor: Executor, actor: Actor, isStaff: boolean) {
	const orgFilter = isStaff
		? undefined
		: sql`${raffles.operatorId} in (select organization_id from app.organization_memberships where user_id = ${actor.id} and is_active)`;
	const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
	const [sales] = await executor
		.select({ total: sum(orders.totalAmount), count: sql<number>`count(*)::int` })
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(and(eq(orders.status, 'paid'), gte(orders.paidAt, since), orgFilter));
	const [pending] = await executor
		.select({ count: sql<number>`count(*)::int` })
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(and(eq(orders.status, 'pending_payment'), orgFilter));
	const [declarations] = await executor
		.select({ count: sql<number>`count(*)::int` })
		.from(paymentDeclarations)
		.where(eq(paymentDeclarations.status, 'pending'));
	const [alerts] = await executor
		.select({ count: sql<number>`count(*)::int` })
		.from(complianceAlerts)
		.where(eq(complianceAlerts.status, 'open'));
	const [kyc] = await executor
		.select({ count: sql<number>`count(*)::int` })
		.from(playerProfiles)
		.where(eq(playerProfiles.kycStatus, 'pending'));
	const [next] = await executor
		.select({
			id: raffles.id,
			name: raffles.publicName,
			drawAt: raffles.officialDrawAt,
			status: raffles.status
		})
		.from(raffles)
		.where(
			and(
				inArray(raffles.status, ['published', 'sales_open', 'awaiting_official_result']),
				sql`${raffles.officialDrawAt} > now()`,
				orgFilter
			)
		)
		.orderBy(raffles.officialDrawAt)
		.limit(1);
	const daily = await executor
		.select({
			day: sql<string>`to_char(${orders.paidAt} at time zone 'America/Montevideo', 'YYYY-MM-DD')`,
			total: sql<string>`sum(${orders.totalAmount})::text`
		})
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(and(eq(orders.status, 'paid'), gte(orders.paidAt, since), orgFilter))
		.groupBy(sql`1`)
		.orderBy(sql`1`);
	return {
		salesTotal: sales?.total ?? '0',
		salesCount: sales?.count ?? 0,
		pendingOrders: pending?.count ?? 0,
		pendingDeclarations: declarations?.count ?? 0,
		openAlerts: alerts?.count ?? 0,
		pendingKyc: kyc?.count ?? 0,
		nextDraw: next ?? null,
		daily
	};
}

export async function recentAuditEvents(executor: Executor, limit = 100) {
	return executor.select().from(auditEvents).orderBy(desc(auditEvents.sequence)).limit(limit);
}

export async function findOrderByReference(executor: Executor, reference: string) {
	const [row] = await executor
		.select()
		.from(orders)
		.where(eq(orders.publicReference, reference.trim().toUpperCase()));
	return row ?? null;
}

export async function findProfileByEmail(executor: Executor, email: string) {
	const [row] = await executor
		.select()
		.from(playerProfiles)
		.where(sql`lower(${playerProfiles.email}) = lower(${email.trim()})`);
	return row ?? null;
}
