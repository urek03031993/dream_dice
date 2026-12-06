/** POST: creates (or returns, on a repeated idempotency key) an order and its payment. */
import { api, parse, readJson, requireUser, throttle } from '$lib/server/http/api';
import { checkoutSchema } from '$lib/server/http/schemas';
import { createCheckout } from '$lib/server/domain/ticketing/service';
import { startProviderCheckout } from '$lib/server/domain/payments/service';
import { offlineInstructions } from '$lib/server/domain/payments/offline';

export const POST = api(
	async (event) => {
		const buyer = requireUser(event.locals);
		await throttle(event, 'checkout');
		const body = parse(checkoutSchema, await readJson(event.request));
		const result = await createCheckout(event.locals.db, {
			raffleId: body.raffle_id,
			buyer,
			quantity: body.quantity,
			selectedNumbers: body.selected_numbers,
			idempotencyKey: body.idempotency_key,
			provider: body.provider,
			offlineMethod: body.offline_method ?? null,
			meta: event.locals.meta
		});
		const { order, payment } = result;
		return {
			order: {
				id: order.id,
				reference: order.publicReference,
				status: order.status,
				total_amount: order.totalAmount,
				currency: order.currency,
				expires_at: order.expiresAt,
				ticket_numbers: result.tickets.map((t) => t.number)
			},
			provider: payment.provider,
			checkout_url:
				payment.provider === 'manual'
					? null
					: order.status === 'pending_payment'
						? await startProviderCheckout(event.locals.db, payment.id)
						: null,
			offline_instructions:
				payment.provider === 'manual' && payment.offlineMethod
					? offlineInstructions(payment.offlineMethod, order)
					: null,
			reused: result.reused
		};
	},
	{ status: 201 }
);
