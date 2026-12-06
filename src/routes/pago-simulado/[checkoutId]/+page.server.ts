/**
 * The built-in simulated gateway. The buyer approves or rejects the payment and
 * this page sends a signed webhook through the same verification path as any
 * provider (HMAC over the timestamp and raw body).
 */
import { randomUUID } from 'node:crypto';
import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action } from '$lib/server/http/api';
import { requireLogin } from '$lib/server/http/session';
import { paymentByCheckoutId, processPaymentWebhook } from '$lib/server/domain/payments/service';
import { signSimulatedPayload } from '$lib/server/domain/payments/providers';
import { getConfig } from '$lib/server/runtime';

async function load_(locals: App.Locals, url: URL, checkoutId: string) {
	const user = requireLogin(locals, url);
	const row = await paymentByCheckoutId(locals.db, checkoutId);
	if (row.order.buyerId !== user.id || row.payment.provider !== 'simulated')
		error(404, 'Pago no encontrado.');
	return row;
}

export const load: PageServerLoad = async ({ locals, url, params }) => {
	const { payment, order, raffle } = await load_(locals, url, params.checkoutId);
	return {
		reference: order.publicReference,
		amount: payment.amount,
		currency: payment.currency,
		raffle: raffle.publicName,
		status: payment.status,
		orderStatus: order.status
	};
};

async function send(
	locals: App.Locals,
	url: URL,
	checkoutId: string,
	type: 'payment.approved' | 'payment.rejected'
) {
	const { order } = await load_(locals, url, checkoutId);
	const result = await action(async () => {
		const rawBody = JSON.stringify({
			id: `sim_${randomUUID()}`,
			type,
			data: { checkout_id: checkoutId, payment_id: `SIM-${randomUUID().slice(0, 8).toUpperCase()}` }
		});
		const timestamp = String(Math.floor(Date.now() / 1000));
		const secret = getConfig().webhookSecrets.simulated?.[0] ?? '';
		await processPaymentWebhook(locals.db, 'simulated', {
			rawBody,
			headers: {
				'x-timestamp': timestamp,
				'x-signature': signSimulatedPayload(secret, timestamp, rawBody),
				'content-type': 'application/json'
			},
			query: new URLSearchParams()
		});
		return null;
	});
	if (result) return result;
	redirect(
		303,
		`/cuenta/ordenes/${order.publicReference}?pago=${type === 'payment.approved' ? 'ok' : 'error'}`
	);
}

export const actions: Actions = {
	approve: ({ locals, url, params }) => send(locals, url, params.checkoutId, 'payment.approved'),
	reject: ({ locals, url, params }) => send(locals, url, params.checkoutId, 'payment.rejected')
};
