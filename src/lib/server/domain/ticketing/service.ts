/**
 * Checkout and ticket queries (port of `ticketing.application.services`).
 *
 * `createCheckout` is idempotent on the client's key, locks the raffle (so two
 * checkouts for the same number serialise and exactly one wins), releases
 * expired reservations lazily, passes the purchase gate and creates the order,
 * its PENDING_PAYMENT tickets and the payment.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray, notInArray } from 'drizzle-orm';
import { Conflict, NotFound, PermissionDenied, ValidationError } from '../../common/errors';
import { addHours, addMinutes, earliest } from '../../common/time';
import { inTransaction, lockForUpdate, type Executor } from '../../db/tx';
import {
	orders,
	paymentDeclarations,
	payments,
	raffles,
	tickets,
	type OfflinePaymentMethod,
	type Order,
	type Payment,
	type PaymentProvider,
	type Ticket
} from '../../db/schema';
import { getConfig } from '../../runtime';
import { assertCanPurchase } from '../accounts/service';
import { recordEvent } from '../audit/service';
import { mayAcceptSales } from '../raffles/service';
import type { Actor, RequestMeta } from '../types';
import { expirePendingOrders } from './expiry';

export const CHECKOUT_PROVIDERS = ['simulated', 'mercado_pago', 'manual'] as const;
export type CheckoutProvider = (typeof CHECKOUT_PROVIDERS)[number];

export interface CheckoutInput {
	raffleId: string;
	buyer: Actor & { email: string };
	quantity?: number;
	selectedNumbers?: string[];
	idempotencyKey: string;
	provider: CheckoutProvider;
	offlineMethod?: OfflinePaymentMethod | null;
	meta?: RequestMeta;
}

export interface CheckoutResult {
	order: Order;
	payment: Payment;
	tickets: Ticket[];
	reused: boolean;
}

export function normalizeTicketNumber(raw: string, digits: number, capacity: number): string {
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed) || trimmed.length > digits || Number(trimmed) >= capacity) {
		throw new ValidationError(`Invalid number: ${raw}`, { selected_numbers: 'invalid' });
	}
	return trimmed.padStart(digits, '0');
}

export function newVerificationCode(): string {
	return randomBytes(32).toString('base64url');
}

async function existingCheckout(executor: Executor, order: Order): Promise<CheckoutResult> {
	const [payment] = await executor
		.select()
		.from(payments)
		.where(eq(payments.orderId, order.id))
		.orderBy(desc(payments.createdAt))
		.limit(1);
	const orderTickets = await executor.select().from(tickets).where(eq(tickets.orderId, order.id));
	return { order, payment, tickets: orderTickets, reused: true };
}

export async function createCheckout(
	executor: Executor,
	input: CheckoutInput
): Promise<CheckoutResult> {
	const config = getConfig();
	if (!CHECKOUT_PROVIDERS.includes(input.provider)) {
		throw new ValidationError('Unknown payment method.', { provider: 'invalid' });
	}
	if (input.provider === 'manual' && !input.offlineMethod) {
		throw new ValidationError('Choose how you will pay.', { offline_method: 'required' });
	}
	if (!input.idempotencyKey || input.idempotencyKey.length > 255) {
		throw new ValidationError('A valid idempotency key is required.', {
			idempotency_key: 'invalid'
		});
	}
	const selected = input.selectedNumbers ?? [];
	if (selected.length && input.quantity !== undefined && input.quantity !== selected.length) {
		throw new ValidationError('The quantity does not match the selected numbers.', {
			quantity: 'mismatch'
		});
	}
	const quantity = selected.length ? selected.length : (input.quantity ?? 1);
	if (!Number.isInteger(quantity) || quantity < 1) {
		throw new ValidationError('Choose at least one ticket.', { quantity: 'invalid' });
	}
	if (quantity > config.maxTicketsPerOrder) {
		throw new ValidationError(`At most ${config.maxTicketsPerOrder} tickets per order.`, {
			quantity: 'too_many'
		});
	}

	return inTransaction(executor, async (tx) => {
		const [existing] = await tx
			.select()
			.from(orders)
			.where(eq(orders.idempotencyKey, input.idempotencyKey));
		if (existing) {
			if (existing.buyerId !== input.buyer.id || existing.raffleId !== input.raffleId) {
				throw new Conflict('Idempotency key already used.');
			}
			return existingCheckout(tx, existing);
		}

		const raffle = await lockForUpdate(tx, raffles, input.raffleId);
		if (!raffle) throw new NotFound('Raffle not found.');
		const now = new Date();
		if (!mayAcceptSales(raffle, now)) {
			throw new Conflict('The raffle is not accepting sales right now.');
		}
		const total = new Decimal(raffle.ticketPrice).times(quantity);
		const profile = await assertCanPurchase(tx, {
			userId: input.buyer.id,
			currency: raffle.currency,
			amount: total
		});

		await expirePendingOrders(tx, { raffleId: raffle.id, now });

		const takenRows = await tx
			.select({ number: tickets.normalizedNumber })
			.from(tickets)
			.where(
				and(
					eq(tickets.raffleId, raffle.id),
					notInArray(tickets.status, ['available', 'voided', 'refunded'])
				)
			);
		const taken = new Set(takenRows.map((row) => row.number));
		if (taken.size + quantity > raffle.totalTicketCapacity) {
			throw new Conflict('Not enough tickets available.');
		}

		const numbers: string[] = [];
		if (input.selectedNumbers?.length) {
			for (const raw of input.selectedNumbers) {
				const n = normalizeTicketNumber(raw, raffle.ticketDigits, raffle.totalTicketCapacity);
				if (numbers.includes(n)) {
					throw new ValidationError(`Duplicate number: ${n}`, { selected_numbers: 'duplicate' });
				}
				if (taken.has(n)) throw new Conflict(`Number ${n} is not available.`);
				numbers.push(n);
			}
		} else {
			while (numbers.length < quantity) {
				const n = String(randomInt(raffle.totalTicketCapacity)).padStart(raffle.ticketDigits, '0');
				if (!taken.has(n) && !numbers.includes(n)) numbers.push(n);
			}
		}

		const ttl =
			input.provider === 'manual'
				? addHours(now, config.offlinePaymentTtlHours)
				: addMinutes(now, config.onlineReservationMinutes);
		const expiresAt = earliest(ttl, raffle.salesCloseAt);

		const [order] = await tx
			.insert(orders)
			.values({
				raffleId: raffle.id,
				buyerId: input.buyer.id,
				publicReference: `ORD-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`,
				idempotencyKey: input.idempotencyKey,
				status: 'pending_payment',
				currency: raffle.currency,
				subtotalAmount: total.toFixed(2),
				totalAmount: total.toFixed(2),
				ticketCount: quantity,
				expiresAt,
				buyerEmailSnapshot: input.buyer.email || profile.email,
				buyerFullNameSnapshot: profile.fullName,
				buyerCountryCodeSnapshot: profile.countryCode,
				metadata: {
					client_ip: input.meta?.ipAddress ?? null,
					user_agent: (input.meta?.userAgent ?? '').slice(0, 255)
				}
			})
			.returning();
		const createdTickets = await tx
			.insert(tickets)
			.values(
				numbers.map((n) => ({
					raffleId: raffle.id,
					number: n,
					normalizedNumber: n,
					orderId: order.id,
					ownerId: input.buyer.id,
					status: 'pending_payment' as const,
					reservedUntil: expiresAt,
					publicVerificationCode: newVerificationCode()
				}))
			)
			.returning();
		const [payment] = await tx
			.insert(payments)
			.values({
				orderId: order.id,
				provider: input.provider as PaymentProvider,
				offlineMethod: input.provider === 'manual' ? input.offlineMethod! : null,
				providerCheckoutId: randomUUID().replace(/-/g, ''),
				status: 'pending',
				currency: order.currency,
				amount: total.toFixed(2),
				initiatedAt: now
			})
			.returning();
		await recordEvent(tx, {
			action: 'order.created',
			targetType: 'order',
			targetId: order.id,
			actor: input.buyer,
			raffleId: raffle.id,
			organizationId: raffle.operatorId,
			meta: input.meta,
			payload: {
				quantity,
				provider: input.provider,
				offline_method: input.offlineMethod ?? null,
				checkout_id: payment.providerCheckoutId
			}
		});
		return { order, payment, tickets: createdTickets, reused: false };
	});
}

/** The buyer abandons an unpaid order: its numbers are released at once. */
export async function cancelOrder(executor: Executor, input: { buyer: Actor; orderId: string }) {
	return inTransaction(executor, async (tx) => {
		const order = await lockForUpdate(tx, orders, input.orderId);
		if (!order || order.buyerId !== input.buyer.id) throw new NotFound('Order not found.');
		if (order.status !== 'pending_payment')
			throw new Conflict('Only an unpaid order can be cancelled.');
		const [declared] = await tx
			.select({ id: paymentDeclarations.id })
			.from(paymentDeclarations)
			.where(
				and(eq(paymentDeclarations.orderId, order.id), eq(paymentDeclarations.status, 'pending'))
			);
		if (declared) throw new Conflict('A payment was already declared for this order.');
		const now = new Date();
		await tx
			.delete(tickets)
			.where(and(eq(tickets.orderId, order.id), eq(tickets.status, 'pending_payment')));
		await tx
			.update(payments)
			.set({ status: 'cancelled' })
			.where(and(eq(payments.orderId, order.id), inArray(payments.status, ['created', 'pending'])));
		const [updated] = await tx
			.update(orders)
			.set({ status: 'cancelled', cancelledAt: now })
			.where(eq(orders.id, order.id))
			.returning();
		await recordEvent(tx, {
			action: 'order.cancelled',
			targetType: 'order',
			targetId: order.id,
			actor: input.buyer,
			raffleId: order.raffleId
		});
		return updated;
	});
}

// --- Queries ---------------------------------------------------------------------

export async function verifyTicketPublicly(executor: Executor, verificationCode: string) {
	const [row] = await executor
		.select({ ticket: tickets, raffle: raffles })
		.from(tickets)
		.innerJoin(raffles, eq(raffles.id, tickets.raffleId))
		.where(eq(tickets.publicVerificationCode, verificationCode));
	if (!row) throw new NotFound('Ticket not found.');
	const announced = ['awarded', 'fulfilment_in_progress', 'closed'].includes(row.raffle.status);
	return {
		raffleSlug: row.raffle.publicSlug,
		raffleName: row.raffle.publicName,
		officialDrawAt: row.raffle.officialDrawAt,
		ticketNumber: row.ticket.number,
		ticketStatus: row.ticket.status,
		isEligible: row.ticket.status === 'eligible' || row.ticket.status === 'winner',
		resultAnnounced: announced,
		isWinner: announced && row.ticket.status === 'winner'
	};
}

export async function ordersForBuyer(executor: Executor, buyerId: string) {
	return executor
		.select({
			order: orders,
			raffle: { publicName: raffles.publicName, publicSlug: raffles.publicSlug }
		})
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(eq(orders.buyerId, buyerId))
		.orderBy(desc(orders.createdAt));
}

export async function orderForBuyer(executor: Executor, buyer: Actor, orderRef: string) {
	const [row] = await executor
		.select({ order: orders, raffle: raffles })
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(
			and(
				eq(orders.buyerId, buyer.id),
				orderRef.startsWith('ORD-') ? eq(orders.publicReference, orderRef) : eq(orders.id, orderRef)
			)
		);
	if (!row) throw new NotFound('Order not found.');
	const [orderTickets, orderPayments, declarations] = await Promise.all([
		executor
			.select()
			.from(tickets)
			.where(eq(tickets.orderId, row.order.id))
			.orderBy(asc(tickets.normalizedNumber)),
		executor.select().from(payments).where(eq(payments.orderId, row.order.id)),
		executor
			.select()
			.from(paymentDeclarations)
			.where(eq(paymentDeclarations.orderId, row.order.id))
			.orderBy(desc(paymentDeclarations.createdAt))
	]);
	return { ...row, tickets: orderTickets, payments: orderPayments, declarations };
}

export async function ticketsForBuyer(executor: Executor, buyerId: string) {
	return executor
		.select({
			ticket: tickets,
			raffle: {
				publicName: raffles.publicName,
				publicSlug: raffles.publicSlug,
				status: raffles.status,
				officialDrawAt: raffles.officialDrawAt
			}
		})
		.from(tickets)
		.innerJoin(raffles, eq(raffles.id, tickets.raffleId))
		.where(
			and(
				eq(tickets.ownerId, buyerId),
				inArray(tickets.status, [
					'issued',
					'eligible',
					'winner',
					'not_winner',
					'refunded',
					'disputed'
				])
			)
		)
		.orderBy(desc(tickets.issuedAt));
}

export function assertOwner(order: Order, actor: Actor) {
	if (order.buyerId !== actor.id) {
		throw new PermissionDenied('You cannot view an order that belongs to someone else.');
	}
}
