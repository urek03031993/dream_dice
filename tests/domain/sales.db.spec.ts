/** Ports of Django's ticketing and payments tests: checkout, orders, verification, webhooks, refunds, AML. */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	complianceAlerts,
	ledgerEntries,
	orders,
	paymentWebhookEvents,
	payments,
	tickets
} from '../../src/lib/server/db/schema';
import {
	createCheckout,
	verifyTicketPublicly
} from '../../src/lib/server/domain/ticketing/service';
import { expirePendingOrders } from '../../src/lib/server/domain/ticketing/expiry';
import { resolveAlert, screenPaidOrder } from '../../src/lib/server/domain/compliance/service';
import { unbalancedTransactions } from '../../src/lib/server/domain/ledger/service';
import { hit } from '../../src/lib/server/http/rate-limit';
import { overrideConfig } from '../../src/lib/server/runtime';
import { POST as checkoutEndpoint } from '../../src/routes/api/v1/checkout/+server';
import { GET as myOrders } from '../../src/routes/api/v1/me/orders/+server';
import { GET as myOrder } from '../../src/routes/api/v1/me/orders/[ref]/+server';
import { GET as myTickets } from '../../src/routes/api/v1/me/tickets/+server';
import { GET as verifyEndpoint } from '../../src/routes/api/v1/public/tickets/[code]/+server';
import { POST as webhook } from '../../src/routes/api/v1/webhooks/payments/[provider]/+server';
import { call } from '../harness/api';
import { useDomain, type User } from '../harness/domain';

const t = useDomain();

async function openRaffle(extra = {}) {
	return t.makeRaffle({ status: 'sales_open', ...extra });
}

function checkout(raffleId: string, body: Record<string, unknown> = {}, user: User = t.buyer) {
	return call(checkoutEndpoint, {
		db: t.db,
		user,
		body: {
			raffle_id: raffleId,
			provider: 'simulated',
			idempotency_key: `key-${crypto.randomUUID()}`,
			...body
		}
	});
}

async function pendingOrder(numbers = ['07']) {
	const raffle = await openRaffle();
	const result = await createCheckout(t.db, {
		raffleId: raffle.id,
		buyer: t.buyer,
		selectedNumbers: numbers,
		idempotencyKey: `key-${crypto.randomUUID()}`,
		provider: 'simulated'
	});
	return { raffle, ...result };
}

function sendWebhook(rawBody: string, headers: Record<string, string>, provider = 'simulated') {
	return call(webhook, {
		db: t.db,
		params: { provider },
		rawBody,
		headers: { 'content-type': 'application/json', ...headers }
	});
}

async function signed(
	type: string,
	checkoutId: string,
	eventId = 'evt_1',
	data: Record<string, string> = {}
) {
	const body = t.webhookBody(type, checkoutId, eventId, data);
	return sendWebhook(body, t.signedHeaders(body));
}

describe('tickets (Django TicketModelTests)', () => {
	it('generates a unique verification code per ticket', async () => {
		const { tickets: created } = await pendingOrder(['01', '02']);
		expect(new Set(created.map((x) => x.publicVerificationCode)).size).toBe(2);
		expect(created[0].publicVerificationCode.length).toBeGreaterThanOrEqual(40);
	});
});

describe('checkout API (Django CheckoutApiTests)', () => {
	it('creates a pending order and reserves the tickets', async () => {
		const raffle = await openRaffle();
		const res = await checkout(raffle.id, { selected_numbers: ['07', '42'] });
		expect(res.status).toBe(201);
		expect(res.json.order).toMatchObject({ status: 'pending_payment', total_amount: '200.00' });
		expect(res.json.checkout_url).toMatch(/\/pago-simulado\//);
		const reserved = await t.db.select().from(tickets).where(eq(tickets.raffleId, raffle.id));
		expect(reserved.map((x) => x.status)).toEqual(['pending_payment', 'pending_payment']);
	});

	it('normalises selected numbers', async () => {
		const raffle = await openRaffle();
		const res = await checkout(raffle.id, { selected_numbers: ['7'] });
		expect(res.json.order.ticket_numbers).toEqual(['07']);
	});

	it('rejects the same number in a different format', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { selected_numbers: ['7', '07'] })).status).toBe(400);
	});

	it('rejects duplicate numbers', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { selected_numbers: ['07', '07'] })).status).toBe(400);
	});

	it('rejects a quantity mismatch', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { quantity: 3, selected_numbers: ['07'] })).status).toBe(400);
	});

	it('rejects a number out of range', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { selected_numbers: ['100'] })).status).toBe(400);
	});

	it('rejects a non-numeric number', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { selected_numbers: ['7a'] })).status).toBe(400);
	});

	it('rejects a taken number', async () => {
		const raffle = await openRaffle();
		await t.sell(raffle, t.otherBuyer, ['07']);
		const res = await checkout(raffle.id, { selected_numbers: ['07'] });
		expect(res.status).toBe(409);
	});

	it('rejects when capacity is exhausted', async () => {
		const raffle = await openRaffle({ totalTicketCapacity: 2 });
		await t.sell(raffle, t.otherBuyer, ['00', '01']);
		expect((await checkout(raffle.id, { quantity: 1 })).status).toBe(409);
	});

	it('voided and refunded numbers can be sold again (spec: partial unique index)', async () => {
		const raffle = await openRaffle();
		await t.sell(raffle, t.otherBuyer, ['07'], 'voided', 'cancelled');
		expect((await checkout(raffle.id, { selected_numbers: ['07'] })).status).toBe(201);
	});

	it('a retry with the same key returns the same order', async () => {
		const raffle = await openRaffle();
		const body = { selected_numbers: ['07'], idempotency_key: 'same-key-123' };
		const first = await checkout(raffle.id, body);
		const second = await checkout(raffle.id, body);
		expect(second.json.order.reference).toBe(first.json.order.reference);
		expect(second.json.reused).toBe(true);
	});

	it("another user's key is a conflict", async () => {
		const raffle = await openRaffle();
		await checkout(raffle.id, { selected_numbers: ['07'], idempotency_key: 'shared-key-1' });
		expect(
			(
				await checkout(
					raffle.id,
					{ selected_numbers: ['08'], idempotency_key: 'shared-key-1' },
					t.otherBuyer
				)
			).status
		).toBe(409);
	});

	it('expired orders release their numbers (lazily, inside the next checkout)', async () => {
		const raffle = await openRaffle();
		const { order } = await t.sell(
			raffle,
			t.otherBuyer,
			['07'],
			'pending_payment',
			'pending_payment'
		);
		await t.db
			.update(orders)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(orders.id, order.id));
		expect((await checkout(raffle.id, { selected_numbers: ['07'] })).status).toBe(201);
		const [expired] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(expired.status).toBe('expired');
	});

	it('a raffle without open sales is refused', async () => {
		const raffle = await t.makeRaffle({ status: 'published' });
		expect((await checkout(raffle.id, { selected_numbers: ['07'] })).status).toBe(409);
	});

	it('rejects outside the sales window', async () => {
		const raffle = await openRaffle({
			salesCloseAt: new Date(Date.now() - 1000),
			salesOpenAt: new Date(Date.now() - 86_400_000)
		});
		expect((await checkout(raffle.id, { selected_numbers: ['07'] })).status).toBe(409);
	});

	it('rejects a short idempotency key', async () => {
		const raffle = await openRaffle();
		expect(
			(await checkout(raffle.id, { selected_numbers: ['07'], idempotency_key: 'x' })).status
		).toBe(400);
	});

	it('rejects a quantity over the limit', async () => {
		const raffle = await openRaffle();
		expect((await checkout(raffle.id, { quantity: 51 })).status).toBe(400);
	});

	it('anonymous is rejected', async () => {
		const raffle = await openRaffle();
		expect(
			(
				await call(checkoutEndpoint, {
					db: t.db,
					body: { raffle_id: raffle.id, provider: 'simulated', idempotency_key: 'abcdefgh' }
				})
			).status
		).toBe(401);
	});

	it('is throttled (15 checkouts per hour)', async () => {
		for (let i = 0; i < 15; i++) await hit(t.db, 'checkout', t.buyer.id);
		const raffle = await openRaffle();
		const res = await checkout(raffle.id, { selected_numbers: ['07'] });
		expect(res.status).toBe(429);
		expect(res.headers.get('retry-after')).toBeTruthy();
	});

	it('offline checkout reserves 48 h (capped at sales close) and returns instructions', async () => {
		const raffle = await openRaffle();
		const res = await checkout(raffle.id, {
			selected_numbers: ['07'],
			provider: 'manual',
			offline_method: 'redpagos'
		});
		expect(res.json.offline_instructions).toMatchObject({ method: 'redpagos' });
		expect(new Date(res.json.order.expires_at).getTime()).toBe(raffle.salesCloseAt!.getTime());
	});

	it('two concurrent checkouts for the same number: exactly one wins', async () => {
		const raffle = await openRaffle();
		const results = await Promise.all([
			checkout(raffle.id, { selected_numbers: ['33'] }),
			checkout(raffle.id, { selected_numbers: ['33'] }, t.otherBuyer)
		]);
		expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
	});
});

describe('my orders and tickets (Django MyOrdersAndTicketsApiTests)', () => {
	it('lists only own orders', async () => {
		const raffle = await openRaffle();
		await t.sell(raffle, t.buyer, ['01']);
		await t.sell(raffle, t.otherBuyer, ['02']);
		expect((await call(myOrders, { db: t.db, user: t.buyer })).json).toHaveLength(1);
	});

	it('order detail with sorted tickets', async () => {
		const raffle = await openRaffle();
		const { order } = await t.sell(raffle, t.buyer, ['42', '07']);
		const res = await call(myOrder, {
			db: t.db,
			user: t.buyer,
			params: { ref: order.publicReference }
		});
		expect(res.json.tickets.map((x: { number: string }) => x.number)).toEqual(['07', '42']);
	});

	it("another user's order is not found", async () => {
		const raffle = await openRaffle();
		const { order } = await t.sell(raffle, t.otherBuyer, ['07']);
		expect(
			(await call(myOrder, { db: t.db, user: t.buyer, params: { ref: order.publicReference } }))
				.status
		).toBe(404);
	});

	it('lists only own issued tickets', async () => {
		const raffle = await openRaffle();
		await t.sell(raffle, t.buyer, ['01']);
		await t.sell(raffle, t.buyer, ['02'], 'pending_payment', 'pending_payment');
		await t.sell(raffle, t.otherBuyer, ['03']);
		const res = await call(myTickets, { db: t.db, user: t.buyer });
		expect(res.json.map((x: { ticket: { number: string } }) => x.ticket.number)).toEqual(['01']);
	});

	it('requires authentication', async () => {
		expect((await call(myOrders, { db: t.db })).status).toBe(401);
	});
});

describe('public ticket verification (Django PublicTicketVerificationApiTests)', () => {
	it('returns only public data', async () => {
		const raffle = await openRaffle();
		const { tickets: sold } = await t.sell(raffle, t.buyer, ['07']);
		const res = await call(verifyEndpoint, {
			db: t.db,
			params: { code: sold[0].publicVerificationCode }
		});
		expect(res.json).toMatchObject({
			ticketNumber: '07',
			isEligible: false,
			resultAnnounced: false
		});
		expect(JSON.stringify(res.json)).not.toContain(t.buyer.email);
	});

	it('eligible after sales close', async () => {
		const raffle = await t.awaitingResult();
		const [ticket] = await t.db
			.select()
			.from(tickets)
			.where(and(eq(tickets.raffleId, raffle.id), eq(tickets.number, '07')));
		expect((await verifyTicketPublicly(t.db, ticket.publicVerificationCode)).isEligible).toBe(true);
	});

	it('winner after the announcement', async () => {
		const award = await t.announcedAward();
		const [ticket] = await t.db.select().from(tickets).where(eq(tickets.id, award.ticketId));
		expect(await verifyTicketPublicly(t.db, ticket.publicVerificationCode)).toMatchObject({
			isWinner: true,
			resultAnnounced: true
		});
	});

	it('an unknown code is not found', async () => {
		expect((await call(verifyEndpoint, { db: t.db, params: { code: 'nope' } })).status).toBe(404);
	});
});

describe('payment webhooks (Django PaymentWebhookApiTests)', () => {
	it('a missing signature is rejected', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		expect(
			(await sendWebhook(body, { 'x-timestamp': String(Math.floor(Date.now() / 1000)) })).status
		).toBe(403);
	});

	it('a wrong signature is rejected', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		expect(
			(await sendWebhook(body, { ...t.signedHeaders(body), 'x-signature': 'ab'.repeat(32) })).status
		).toBe(403);
	});

	it('a wrong secret is rejected', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		expect((await sendWebhook(body, t.signedHeaders(body, undefined, 'other-secret'))).status).toBe(
			403
		);
	});

	it('a missing timestamp is rejected', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		const { 'x-signature': signature } = t.signedHeaders(body);
		expect((await sendWebhook(body, { 'x-signature': signature })).status).toBe(403);
	});

	it('a stale timestamp is rejected', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		expect(
			(await sendWebhook(body, t.signedHeaders(body, Math.floor(Date.now() / 1000) - 3600))).status
		).toBe(403);
	});

	it('the signature binds the timestamp', async () => {
		const { payment } = await pendingOrder();
		const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
		const headers = t.signedHeaders(body);
		headers['x-timestamp'] = String(Number(headers['x-timestamp']) - 1);
		expect((await sendWebhook(body, headers)).status).toBe(403);
	});

	it('the previous secret still works during rotation', async () => {
		const restore = overrideConfig({
			webhookSecrets: { simulated: ['new-secret', 'test-webhook-secret'] }
		});
		try {
			const { payment } = await pendingOrder();
			const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
			expect((await sendWebhook(body, t.signedHeaders(body))).status).toBe(200);
		} finally {
			restore();
		}
	});

	it('a provider without a secret is rejected', async () => {
		const restore = overrideConfig({ webhookSecrets: {} });
		try {
			const { payment } = await pendingOrder();
			const body = t.webhookBody('payment.approved', payment.providerCheckoutId);
			expect((await sendWebhook(body, t.signedHeaders(body))).status).toBe(403);
		} finally {
			restore();
		}
	});

	it('an approved payment issues the tickets', async () => {
		const { payment, order } = await pendingOrder(['07', '08']);
		expect(
			(
				await signed('payment.approved', payment.providerCheckoutId, 'evt_1', {
					payment_id: 'PSP-1'
				})
			).status
		).toBe(200);
		const [paid] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(paid.status).toBe('paid');
		const issued = await t.db.select().from(tickets).where(eq(tickets.orderId, order.id));
		expect(issued.every((x) => x.status === 'issued' && x.reservedUntil === null)).toBe(true);
		const [p] = await t.db.select().from(payments).where(eq(payments.id, payment.id));
		expect(p).toMatchObject({ status: 'approved', providerPaymentId: 'PSP-1' });
	});

	it('an approved payment writes a balanced ledger transaction', async () => {
		const { payment } = await pendingOrder();
		await signed('payment.approved', payment.providerCheckoutId);
		const entries = await t.db
			.select()
			.from(ledgerEntries)
			.where(eq(ledgerEntries.paymentId, payment.id));
		expect(entries.map((e) => `${e.direction}:${e.accountCode}:${e.amount}`).sort()).toEqual([
			'credit:sales_holding:100.00',
			'debit:psp_receivable:100.00'
		]);
		expect(await unbalancedTransactions(t.db)).toEqual([]);
	});

	it('stores the event with the signature redacted', async () => {
		const { payment } = await pendingOrder();
		await signed('payment.approved', payment.providerCheckoutId);
		const [event] = await t.db.select().from(paymentWebhookEvents);
		expect(event.headersRedacted['x-signature']).toBe('[redacted]');
		expect(event).toMatchObject({ signatureValid: true, processingError: '' });
	});

	it('a duplicate event is acknowledged once', async () => {
		const { payment } = await pendingOrder();
		await signed('payment.approved', payment.providerCheckoutId, 'evt_dup');
		const second = await signed('payment.approved', payment.providerCheckoutId, 'evt_dup');
		expect(second.json.duplicate).toBe(true);
		expect(await t.db.select().from(paymentWebhookEvents)).toHaveLength(1);
	});

	it('a rejected payment cancels the order and releases the numbers', async () => {
		const { payment, order } = await pendingOrder();
		await signed('payment.rejected', payment.providerCheckoutId);
		const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(row.status).toBe('cancelled');
		expect(await t.db.select().from(tickets).where(eq(tickets.orderId, order.id))).toHaveLength(0);
	});

	it('an unknown checkout is recorded with an error', async () => {
		await signed('payment.approved', 'no-such-checkout');
		const [event] = await t.db.select().from(paymentWebhookEvents);
		expect(event.processingError).toBe('Unknown payment.');
	});

	it('approval of an expired order is not applied', async () => {
		const { payment, order } = await pendingOrder();
		await t.db
			.update(orders)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(orders.id, order.id));
		await expirePendingOrders(t.db, {});
		await signed('payment.approved', payment.providerCheckoutId);
		const [event] = await t.db.select().from(paymentWebhookEvents);
		expect(event.processingError).toMatch(/status expired/);
	});

	it('an unsupported event type is ignored with 202', async () => {
		const { payment } = await pendingOrder();
		expect((await signed('payment.something', payment.providerCheckoutId)).status).toBe(202);
	});

	it('an event without id is ignored', async () => {
		const body = JSON.stringify({ type: 'payment.approved', data: {} });
		expect((await sendWebhook(body, t.signedHeaders(body))).status).toBe(202);
	});

	it('malformed JSON is a bad request', async () => {
		const body = '{not json';
		expect((await sendWebhook(body, t.signedHeaders(body))).status).toBe(400);
	});

	it('an unknown provider is ignored', async () => {
		expect((await sendWebhook('{}', {}, 'nope')).status).toBe(202);
	});
});

describe('refunds and chargebacks (Django RefundAndChargebackTests)', () => {
	async function paid(numbers = ['07']) {
		const result = await pendingOrder(numbers);
		await signed('payment.approved', result.payment.providerCheckoutId, 'evt_paid');
		return result;
	}

	it('a refund during sales releases the tickets and reverses the ledger', async () => {
		const { payment, order } = await paid();
		await signed('payment.refunded', payment.providerCheckoutId, 'evt_refund');
		const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(row.status).toBe('refunded');
		const [ticket] = await t.db.select().from(tickets).where(eq(tickets.orderId, order.id));
		expect(ticket.status).toBe('refunded');
		expect(
			await t.db.select().from(ledgerEntries).where(eq(ledgerEntries.paymentId, payment.id))
		).toHaveLength(4);
		expect(await unbalancedTransactions(t.db)).toEqual([]);
	});

	it('refunded tickets do not enter the manifest', async () => {
		const { payment, raffle } = await paid();
		await signed('payment.refunded', payment.providerCheckoutId, 'evt_refund');
		const { closeRaffleSales } = await import('../../src/lib/server/domain/raffles/service');
		expect(
			(await closeRaffleSales(t.db, { actor: t.compliance, raffleId: raffle.id }))
				.eligibleTicketCount
		).toBe(0);
	});

	it('a chargeback disputes the tickets', async () => {
		const { payment, order } = await paid();
		await signed('payment.chargeback', payment.providerCheckoutId, 'evt_cb');
		const [ticket] = await t.db.select().from(tickets).where(eq(tickets.orderId, order.id));
		expect(ticket.status).toBe('disputed');
	});

	it('a refund after the eligibility freeze raises an alert and keeps the tickets', async () => {
		const { payment, raffle, order } = await paid();
		const { closeRaffleSales } = await import('../../src/lib/server/domain/raffles/service');
		await closeRaffleSales(t.db, { actor: t.compliance, raffleId: raffle.id });
		await signed('payment.refunded', payment.providerCheckoutId, 'evt_late');
		const [ticket] = await t.db.select().from(tickets).where(eq(tickets.orderId, order.id));
		expect(ticket.status).toBe('eligible');
		const alerts = await t.db
			.select()
			.from(complianceAlerts)
			.where(eq(complianceAlerts.kind, 'refund_after_eligibility'));
		expect(alerts).toHaveLength(1);
	});

	it('a refund of an unapproved payment is recorded as an error', async () => {
		const { payment } = await pendingOrder();
		await signed('payment.refunded', payment.providerCheckoutId, 'evt_r');
		const [event] = await t.db.select().from(paymentWebhookEvents);
		expect(event.processingError).toMatch(/status pending/);
	});
});

describe('AML monitoring (Django AmlMonitoringTests)', () => {
	it('a small order raises nothing', async () => {
		const raffle = await openRaffle();
		const { order } = await t.sell(raffle, t.buyer, ['01']);
		expect(await screenPaidOrder(t.db, order)).toEqual([]);
	});

	it('a large single order', async () => {
		const raffle = await openRaffle({ ticketPrice: '60000.00' });
		const { order } = await t.sell(raffle, t.buyer, ['01', '02']);
		const alerts = await screenPaidOrder(t.db, order);
		expect(alerts.map((a) => a.kind)).toContain('aml_single_transaction');
	});

	it('rolling volume alerts once', async () => {
		const raffle = await openRaffle({ ticketPrice: '90000.00' });
		const orderRows = [];
		for (const n of ['01', '02', '03', '04'])
			orderRows.push((await t.sell(raffle, t.buyer, [n])).order);
		await screenPaidOrder(t.db, orderRows[3]);
		await screenPaidOrder(t.db, orderRows[3]);
		const rolling = await t.db
			.select()
			.from(complianceAlerts)
			.where(eq(complianceAlerts.kind, 'aml_rolling_volume'));
		expect(rolling).toHaveLength(1);
	});

	it('resolving an alert requires a note and happens once', async () => {
		const raffle = await openRaffle({ ticketPrice: '60000.00' });
		const { order } = await t.sell(raffle, t.buyer, ['01', '02']);
		const [alert] = await screenPaidOrder(t.db, order);
		await expect(
			resolveAlert(t.db, {
				alertId: alert.id,
				reviewer: t.compliance,
				status: 'dismissed',
				note: ''
			})
		).rejects.toThrow(/note is required/);
		const resolved = await resolveAlert(t.db, {
			alertId: alert.id,
			reviewer: t.compliance,
			status: 'reported',
			note: 'Reportado a la UIAF'
		});
		expect(resolved.status).toBe('reported');
		await expect(
			resolveAlert(t.db, {
				alertId: alert.id,
				reviewer: t.compliance,
				status: 'dismissed',
				note: 'x'
			})
		).rejects.toThrow(/already been resolved/);
	});
});
