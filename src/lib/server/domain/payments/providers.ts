/**
 * Payment provider adapters behind one interface: the built-in simulated gateway
 * and Mercado Pago (sandbox). Offline (manual) payments have no adapter; they are
 * confirmed by reconciliation (see `offline.ts`).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ValidationError } from '../../common/errors';
import type { Order, Payment, Raffle } from '../../db/schema';
import { getConfig } from '../../runtime';
import type { PaymentOutcome } from './apply';

export class InvalidWebhookSignature extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = 'InvalidWebhookSignature';
	}
}

export interface NormalizedEvent {
	eventId: string;
	eventType: string;
	outcome: PaymentOutcome | null;
	checkoutId: string;
	providerPaymentId: string;
	payload: Record<string, unknown>;
	providerResponse?: Record<string, unknown>;
}

export interface WebhookRequest {
	rawBody: string;
	headers: Record<string, string>;
	query: URLSearchParams;
	now?: Date;
}

export interface ProviderAdapter {
	name: 'simulated' | 'mercado_pago';
	startCheckout(input: { order: Order; payment: Payment; raffle: Raffle }): Promise<{
		redirectUrl: string;
		providerCheckoutId?: string;
		snapshot?: Record<string, unknown>;
	}>;
	/** Verifies the signature and normalises the event. Throws InvalidWebhookSignature. */
	parseWebhook(request: WebhookRequest): Promise<NormalizedEvent>;
}

const header = (headers: Record<string, string>, name: string) =>
	Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

function safeEqualHex(a: string, b: string): boolean {
	const left = Buffer.from(a, 'hex');
	const right = Buffer.from(b, 'hex');
	return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

// --- Simulated gateway -------------------------------------------------------------

export function signSimulatedPayload(secret: string, timestamp: string, rawBody: string): string {
	return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

const SIMULATED_TYPES: Record<string, PaymentOutcome> = {
	'payment.approved': 'approved',
	'payment.rejected': 'rejected',
	'payment.refunded': 'refunded',
	'payment.chargeback': 'chargeback'
};

/**
 * Same contract as Django's webhooks: `X-Signature` = hex HMAC-SHA256 of
 * `"<X-Timestamp>." + raw body`, any secret in the provider's list (rotation),
 * timestamp inside the tolerance window, constant-time comparison.
 */
export const simulatedProvider: ProviderAdapter = {
	name: 'simulated',
	async startCheckout({ payment }) {
		return {
			redirectUrl: `${getConfig().publicBaseUrl}/pago-simulado/${payment.providerCheckoutId}`
		};
	},
	async parseWebhook({ rawBody, headers, now }) {
		const config = getConfig();
		const secrets = config.webhookSecrets.simulated ?? [];
		const signature = header(headers, 'x-signature');
		const timestamp = header(headers, 'x-timestamp');
		if (secrets.length === 0 || !signature || !/^\d+$/.test(timestamp)) {
			throw new InvalidWebhookSignature('missing secret, signature or timestamp');
		}
		const nowSeconds = Math.floor((now ?? new Date()).getTime() / 1000);
		if (Math.abs(nowSeconds - Number(timestamp)) > config.webhookToleranceSeconds) {
			throw new InvalidWebhookSignature('timestamp outside the tolerance window');
		}
		if (
			!secrets.some((secret) =>
				safeEqualHex(signSimulatedPayload(secret, timestamp, rawBody), signature)
			)
		) {
			throw new InvalidWebhookSignature('signature mismatch');
		}
		let payload: Record<string, unknown>;
		try {
			payload = JSON.parse(rawBody) as Record<string, unknown>;
		} catch {
			throw new ValidationError('Malformed JSON body.');
		}
		const data = (payload.data ?? {}) as Record<string, unknown>;
		const type = String(payload.type ?? '');
		return {
			eventId: String(payload.id ?? ''),
			eventType: type,
			outcome: SIMULATED_TYPES[type] ?? null,
			checkoutId: String(data.checkout_id ?? ''),
			providerPaymentId: String(data.payment_id ?? ''),
			payload
		};
	}
};

// --- Mercado Pago (sandbox) --------------------------------------------------------

const MP_API = 'https://api.mercadopago.com';

const MP_STATUS: Record<string, PaymentOutcome> = {
	approved: 'approved',
	rejected: 'rejected',
	cancelled: 'rejected',
	refunded: 'refunded',
	charged_back: 'chargeback'
};

function mercadoPagoToken(): string {
	const token = getConfig().mercadoPago.accessToken;
	if (!token)
		throw new ValidationError('Mercado Pago is not configured.', { provider: 'unavailable' });
	return token;
}

/**
 * Mercado Pago signs notifications with `x-signature: ts=<ts>,v1=<hmac>`, where
 * the HMAC-SHA256 (keyed with the webhook secret) covers
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`. The payment itself is then
 * fetched from the API: the notification body is only a pointer.
 */
export function mercadoPagoManifest(dataId: string, requestId: string, ts: string): string {
	const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
	let manifest = `id:${id};`;
	if (requestId) manifest += `request-id:${requestId};`;
	return `${manifest}ts:${ts};`;
}

export const mercadoPagoProvider: ProviderAdapter = {
	name: 'mercado_pago',
	async startCheckout({ order, payment, raffle }) {
		const token = mercadoPagoToken();
		const base = getConfig().publicBaseUrl;
		const response = await fetch(`${MP_API}/checkout/preferences`, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json',
				'X-Idempotency-Key': payment.id
			},
			body: JSON.stringify({
				items: [
					{
						id: raffle.publicSlug,
						title: `${raffle.publicName} — ${order.ticketCount} número(s)`,
						quantity: 1,
						currency_id: order.currency,
						unit_price: Number(order.totalAmount)
					}
				],
				external_reference: payment.providerCheckoutId,
				notification_url: `${base}/api/v1/webhooks/payments/mercado_pago`,
				back_urls: {
					success: `${base}/cuenta/ordenes/${order.publicReference}?pago=ok`,
					failure: `${base}/cuenta/ordenes/${order.publicReference}?pago=error`,
					pending: `${base}/cuenta/ordenes/${order.publicReference}?pago=pendiente`
				},
				auto_return: 'approved',
				expires: true,
				expiration_date_to: order.expiresAt.toISOString()
			})
		});
		if (!response.ok) {
			throw new ValidationError('Mercado Pago could not start the payment. Try another method.');
		}
		const data = (await response.json()) as {
			id: string;
			init_point: string;
			sandbox_init_point?: string;
		};
		const sandbox = token.startsWith('TEST-');
		return {
			redirectUrl: (sandbox && data.sandbox_init_point) || data.init_point,
			snapshot: { preference_id: data.id, sandbox }
		};
	},
	async parseWebhook({ rawBody, headers, query }) {
		const secret = getConfig().mercadoPago.webhookSecret;
		const signature = header(headers, 'x-signature');
		const requestId = header(headers, 'x-request-id');
		let body: Record<string, unknown>;
		try {
			body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
		} catch {
			throw new ValidationError('Malformed JSON body.');
		}
		const dataId = String(query.get('data.id') ?? (body.data as { id?: unknown })?.id ?? '');
		const parts = Object.fromEntries(
			signature.split(',').map((part) => part.trim().split('=', 2) as [string, string])
		);
		if (!secret || !parts.ts || !parts.v1 || !dataId) {
			throw new InvalidWebhookSignature('missing secret, signature or data id');
		}
		const expected = createHmac('sha256', secret)
			.update(mercadoPagoManifest(dataId, requestId, parts.ts))
			.digest('hex');
		if (!safeEqualHex(expected, parts.v1)) throw new InvalidWebhookSignature('signature mismatch');

		const type = String(body.type ?? query.get('type') ?? '');
		if (type !== 'payment') {
			return {
				eventId: `${type}:${dataId}`,
				eventType: type,
				outcome: null,
				checkoutId: '',
				providerPaymentId: dataId,
				payload: body
			};
		}
		const response = await fetch(`${MP_API}/v1/payments/${encodeURIComponent(dataId)}`, {
			headers: { Authorization: `Bearer ${mercadoPagoToken()}` }
		});
		if (!response.ok) throw new ValidationError('Could not read the payment from Mercado Pago.');
		const mpPayment = (await response.json()) as {
			id: number;
			status: string;
			status_detail?: string;
			external_reference?: string;
			transaction_amount?: number;
			currency_id?: string;
		};
		return {
			// One notification per status change: the status is part of the event id.
			eventId: `${mpPayment.id}:${mpPayment.status}`,
			eventType: `payment.${mpPayment.status}`,
			outcome: MP_STATUS[mpPayment.status] ?? null,
			checkoutId: mpPayment.external_reference ?? '',
			providerPaymentId: String(mpPayment.id),
			payload: body,
			providerResponse: {
				status: mpPayment.status,
				status_detail: mpPayment.status_detail,
				transaction_amount: mpPayment.transaction_amount,
				currency_id: mpPayment.currency_id
			}
		};
	}
};

export const PROVIDERS: Record<'simulated' | 'mercado_pago', ProviderAdapter> = {
	simulated: simulatedProvider,
	mercado_pago: mercadoPagoProvider
};

export function providerFor(name: string): ProviderAdapter | null {
	return name in PROVIDERS ? PROVIDERS[name as keyof typeof PROVIDERS] : null;
}
