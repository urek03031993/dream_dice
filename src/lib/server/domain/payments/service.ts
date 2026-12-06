/**
 * Starting provider checkouts and processing provider webhooks (port of
 * `payments.application.webhook_service`).
 */
import { and, desc, eq } from 'drizzle-orm';
import { Conflict, NotFound } from '../../common/errors';
import { sha256Hex } from '../../common/hashing';
import { inTransaction, type Executor } from '../../db/tx';
import {
	orders,
	paymentWebhookEvents,
	payments,
	raffles,
	type Payment,
	type PaymentProvider
} from '../../db/schema';
import { recordEvent } from '../audit/service';
import { applyPaymentEvent } from './apply';
import { InvalidWebhookSignature, providerFor, type WebhookRequest } from './providers';

export class UnsupportedWebhookEvent extends Error {
	constructor() {
		super('Unsupported webhook event.');
		this.name = 'UnsupportedWebhookEvent';
	}
}

const REDACTED_HEADERS = new Set(['authorization', 'cookie', 'x-signature']);

export interface WebhookResult {
	providerEventId: string;
	isDuplicate: boolean;
	error: string;
}

/** Asks the provider for a checkout URL (simulated page or Mercado Pago). */
export async function startProviderCheckout(executor: Executor, paymentId: string) {
	const [row] = await executor
		.select({ payment: payments, order: orders, raffle: raffles })
		.from(payments)
		.innerJoin(orders, eq(orders.id, payments.orderId))
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(eq(payments.id, paymentId));
	if (!row) throw new NotFound('Payment not found.');
	const adapter = providerFor(row.payment.provider);
	if (!adapter) throw new Conflict('This payment has no online checkout.');
	if (row.order.status !== 'pending_payment')
		throw new Conflict('The order is not awaiting payment.');
	const started = await adapter.startCheckout(row);
	if (started.snapshot) {
		await executor
			.update(payments)
			.set({ paymentMethodSnapshot: started.snapshot })
			.where(eq(payments.id, paymentId));
	}
	return started.redirectUrl;
}

export async function processPaymentWebhook(
	executor: Executor,
	provider: string,
	request: WebhookRequest
): Promise<WebhookResult> {
	const adapter = providerFor(provider);
	if (!adapter) throw new UnsupportedWebhookEvent();
	let event;
	try {
		event = await adapter.parseWebhook(request);
	} catch (error) {
		if (error instanceof InvalidWebhookSignature) {
			console.warn(`Rejected ${provider} webhook: ${error.message}`);
		}
		throw error;
	}
	if (!event.eventId) throw new UnsupportedWebhookEvent();

	return inTransaction(executor, async (tx) => {
		const [duplicate] = await tx
			.select({ id: paymentWebhookEvents.id })
			.from(paymentWebhookEvents)
			.where(
				and(
					eq(paymentWebhookEvents.provider, provider as PaymentProvider),
					eq(paymentWebhookEvents.providerEventId, event.eventId)
				)
			);
		if (duplicate) return { providerEventId: event.eventId, isDuplicate: true, error: '' };
		if (!event.outcome) throw new UnsupportedWebhookEvent();

		const [payment] = await tx
			.select()
			.from(payments)
			.where(
				and(
					eq(payments.provider, provider as PaymentProvider),
					eq(payments.providerCheckoutId, event.checkoutId)
				)
			)
			.for('update');
		let error = payment ? '' : 'Unknown payment.';
		if (payment) {
			error = await applyPaymentEvent(tx, {
				payment,
				outcome: event.outcome,
				providerPaymentId: event.providerPaymentId,
				actorType: 'provider',
				source: { event_id: event.eventId, provider },
				providerResponse: event.providerResponse
			});
		}

		// The event is immutable, so it is created with its processing outcome.
		await tx.insert(paymentWebhookEvents).values({
			provider: provider as PaymentProvider,
			providerEventId: event.eventId,
			eventType: event.eventType,
			signatureValid: true,
			processedAt: new Date(),
			processingError: error,
			headersRedacted: Object.fromEntries(
				Object.entries(request.headers).map(([key, value]) => [
					key,
					REDACTED_HEADERS.has(key.toLowerCase()) ? '[redacted]' : value
				])
			),
			payload: event.payload,
			payloadSha256: sha256Hex(request.rawBody)
		});
		if (!payment) {
			await recordEvent(tx, {
				action: 'payment.webhook_unmatched',
				targetType: 'payment_webhook',
				actorType: 'provider',
				payload: { event_id: event.eventId, provider, checkout_id: event.checkoutId }
			});
		}
		return { providerEventId: event.eventId, isDuplicate: false, error };
	});
}

/** Staff simulate a refund or chargeback on an approved simulated/manual payment (panel). */
export async function simulateReversal(
	executor: Executor,
	input: { paymentId: string; outcome: 'refunded' | 'chargeback'; actor: { id: string } }
) {
	return inTransaction(executor, async (tx) => {
		const [payment] = await tx
			.select()
			.from(payments)
			.where(eq(payments.id, input.paymentId))
			.for('update');
		if (!payment) throw new NotFound('Payment not found.');
		if (payment.provider === 'mercado_pago') {
			throw new Conflict('Mercado Pago refunds come from Mercado Pago.');
		}
		const error = await applyPaymentEvent(tx, {
			payment,
			outcome: input.outcome,
			actor: input.actor,
			actorType: 'user',
			source: { simulated: true }
		});
		if (error) throw new Conflict(error);
		return payment;
	});
}

export async function paymentsForOrder(executor: Executor, orderId: string): Promise<Payment[]> {
	return executor
		.select()
		.from(payments)
		.where(eq(payments.orderId, orderId))
		.orderBy(desc(payments.createdAt));
}

export async function paymentByCheckoutId(executor: Executor, checkoutId: string) {
	const [row] = await executor
		.select({ payment: payments, order: orders, raffle: raffles })
		.from(payments)
		.innerJoin(orders, eq(orders.id, payments.orderId))
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(eq(payments.providerCheckoutId, checkoutId));
	if (!row) throw new NotFound('Payment not found.');
	return row;
}
