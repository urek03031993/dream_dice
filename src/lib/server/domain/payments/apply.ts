/**
 * The one application path for payment outcomes. Webhooks (simulated gateway,
 * Mercado Pago) and offline reconciliation (manual approval, statement import)
 * all end here, so an approval always issues tickets, posts the ledger and runs
 * the AML screen the same way.
 */
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../db/tx';
import { orders, payments, tickets, type LedgerAccountCode, type Payment } from '../../db/schema';
import { recordEvent } from '../audit/service';
import { raiseAlert, screenPaidOrder } from '../compliance/service';
import { postTransaction } from '../ledger/service';
import type { Actor } from '../types';

export type PaymentOutcome = 'approved' | 'rejected' | 'refunded' | 'chargeback';

export interface ApplyInput {
	payment: Payment;
	outcome: PaymentOutcome;
	providerPaymentId?: string;
	actor?: Actor | null;
	actorType: 'user' | 'provider' | 'system';
	/** For the audit trail: webhook event id, declaration id, statement line id... */
	source: Record<string, unknown>;
	providerResponse?: Record<string, unknown>;
}

async function post(
	tx: Tx,
	payment: Payment,
	raffleId: string,
	event: string,
	legs: ['debit' | 'credit', LedgerAccountCode][]
) {
	await postTransaction(tx, {
		postings: legs.map(([direction, accountCode]) => ({
			direction,
			accountCode,
			amount: payment.amount
		})),
		currency: payment.currency,
		idempotencyKey: `payment:${payment.id}:${event}`,
		description: `Payment ${event} (${payment.provider})`,
		raffleId,
		orderId: payment.orderId,
		paymentId: payment.id,
		externalReference: payment.providerPaymentId
	});
}

/** Returns '' when applied, or the reason it was ignored (recorded on the webhook event). */
export async function applyPaymentEvent(tx: Tx, input: ApplyInput): Promise<string> {
	const [payment] = await tx
		.select()
		.from(payments)
		.where(eq(payments.id, input.payment.id))
		.for('update');
	const [order] = await tx
		.select()
		.from(orders)
		.where(eq(orders.id, payment.orderId))
		.for('update');
	const now = new Date();
	let error = '';

	if (input.outcome === 'approved') {
		if (order.status !== 'pending_payment') {
			error = `Order is in status ${order.status}.`;
		} else {
			await tx
				.update(payments)
				.set({
					status: 'approved',
					approvedAt: now,
					providerPaymentId: input.providerPaymentId || payment.providerPaymentId,
					reconciledBy: input.actorType === 'user' ? (input.actor?.id ?? null) : null,
					providerResponseSnapshot: input.providerResponse ?? payment.providerResponseSnapshot
				})
				.where(eq(payments.id, payment.id));
			const [paid] = await tx
				.update(orders)
				.set({ status: 'paid', paidAt: now })
				.where(eq(orders.id, order.id))
				.returning();
			await tx
				.update(tickets)
				.set({ status: 'issued', issuedAt: now, reservedUntil: null })
				.where(and(eq(tickets.orderId, order.id), eq(tickets.status, 'pending_payment')));
			await post(
				tx,
				{ ...payment, providerPaymentId: input.providerPaymentId || payment.providerPaymentId },
				order.raffleId,
				'approved',
				[
					['debit', payment.provider === 'manual' ? 'cash_clearing' : 'psp_receivable'],
					['credit', 'sales_holding']
				]
			);
			await screenPaidOrder(tx, paid);
		}
	} else if (input.outcome === 'rejected') {
		if (payment.status !== 'pending' && payment.status !== 'created') {
			error = `Payment is in status ${payment.status}.`;
		} else {
			await tx.update(payments).set({ status: 'rejected' }).where(eq(payments.id, payment.id));
			if (order.status === 'pending_payment') {
				await tx
					.delete(tickets)
					.where(and(eq(tickets.orderId, order.id), eq(tickets.status, 'pending_payment')));
				await tx
					.update(orders)
					.set({ status: 'cancelled', cancelledAt: now })
					.where(eq(orders.id, order.id));
			}
		}
	} else {
		// Refund or chargeback of an approved payment (always for the full amount).
		if (payment.status !== 'approved') {
			error = `Payment is in status ${payment.status}.`;
		} else {
			const isRefund = input.outcome === 'refunded';
			await tx
				.update(payments)
				.set({ status: isRefund ? 'refunded' : 'chargeback', refundedAt: now })
				.where(eq(payments.id, payment.id));
			await tx
				.update(orders)
				.set({ status: isRefund ? 'refunded' : 'disputed' })
				.where(eq(orders.id, order.id));
			// Tickets still on sale leave the draw. Once sales are closed the eligibility
			// manifest is frozen, so compliance must decide by hand.
			const released = await tx
				.update(tickets)
				.set({ status: isRefund ? 'refunded' : 'disputed' })
				.where(and(eq(tickets.orderId, order.id), eq(tickets.status, 'issued')))
				.returning({ id: tickets.id });
			if (released.length !== order.ticketCount) {
				await raiseAlert(tx, {
					kind: isRefund ? 'refund_after_eligibility' : 'chargeback_after_eligibility',
					userId: order.buyerId,
					order,
					currency: payment.currency,
					amount: payment.amount,
					details: { released_tickets: released.length, ticket_count: order.ticketCount }
				});
			}
			const receivable = payment.provider === 'manual' ? 'cash_clearing' : 'psp_receivable';
			await post(
				tx,
				payment,
				order.raffleId,
				input.outcome,
				isRefund
					? [
							['debit', 'sales_holding'],
							['credit', receivable]
						]
					: [
							['debit', 'chargebacks'],
							['credit', receivable]
						]
			);
		}
	}

	await recordEvent(tx, {
		action: `payment.${input.outcome}`,
		targetType: 'payment',
		targetId: payment.id,
		actor: input.actorType === 'user' ? input.actor : null,
		actorType: input.actorType,
		raffleId: order.raffleId,
		payload: { ...input.source, error }
	});
	return error;
}
