/**
 * Releasing expired reservations. Runs lazily inside every checkout (so
 * correctness never depends on cron timing), from the cron endpoint, and for
 * every unpaid order when sales close.
 */
import { and, eq, inArray, lte, notExists, sql } from 'drizzle-orm';
import type { Executor } from '../../db/tx';
import { orders, paymentDeclarations, payments, tickets } from '../../db/schema';
import { recordEvent } from '../audit/service';

/**
 * Expires PENDING_PAYMENT orders whose reservation ended. An offline order whose
 * player already declared the payment waits for reconciliation until sales
 * close (`all: true`), when every unpaid order expires.
 */
export async function expirePendingOrders(
	executor: Executor,
	input: { raffleId?: string; now?: Date; all?: boolean }
): Promise<number> {
	const now = input.now ?? new Date();
	const conditions = [eq(orders.status, 'pending_payment')];
	if (input.raffleId) conditions.push(eq(orders.raffleId, input.raffleId));
	if (!input.all) {
		conditions.push(lte(orders.expiresAt, now));
		conditions.push(
			notExists(
				executor
					.select({ one: sql`1` })
					.from(paymentDeclarations)
					.where(
						and(
							eq(paymentDeclarations.orderId, orders.id),
							eq(paymentDeclarations.status, 'pending')
						)
					)
			)
		);
	}
	const stale = await executor
		.select({ id: orders.id, raffleId: orders.raffleId })
		.from(orders)
		.where(and(...conditions))
		.for('update', { skipLocked: true });
	if (stale.length === 0) return 0;
	const ids = stale.map((order) => order.id);

	await executor
		.delete(tickets)
		.where(and(inArray(tickets.orderId, ids), eq(tickets.status, 'pending_payment')));
	await executor
		.update(payments)
		.set({ status: 'cancelled' })
		.where(and(inArray(payments.orderId, ids), inArray(payments.status, ['created', 'pending'])));
	await executor
		.update(paymentDeclarations)
		.set({
			status: 'rejected',
			rejectionReason: 'Not reconciled before the order expired.',
			reviewedAt: now
		})
		.where(
			and(inArray(paymentDeclarations.orderId, ids), eq(paymentDeclarations.status, 'pending'))
		);
	await executor
		.update(orders)
		.set({ status: 'expired', cancelledAt: now })
		.where(inArray(orders.id, ids));
	for (const order of stale) {
		await recordEvent(executor, {
			action: 'order.expired',
			targetType: 'order',
			targetId: order.id,
			actorType: 'system',
			raffleId: order.raffleId
		});
	}
	return stale.length;
}
