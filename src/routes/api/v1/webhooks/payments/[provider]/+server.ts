/**
 * POST: payment provider webhooks. Unauthenticated: trusted only through the
 * provider's signature. Unsupported events return 202 so providers stop retrying.
 */
import { json } from '@sveltejs/kit';
import { api, throttle } from '$lib/server/http/api';
import {
	processPaymentWebhook,
	UnsupportedWebhookEvent
} from '$lib/server/domain/payments/service';
import { InvalidWebhookSignature } from '$lib/server/domain/payments/providers';

export const POST = api(async (event) => {
	await throttle(
		event,
		'payment_webhook',
		`${event.params.provider}:${event.locals.meta.ipAddress}`
	);
	const rawBody = await event.request.text();
	const headers = Object.fromEntries(event.request.headers.entries());
	try {
		const result = await processPaymentWebhook(event.locals.db, event.params.provider!, {
			rawBody,
			headers,
			query: event.url.searchParams
		});
		return json({ received: true, duplicate: result.isDuplicate }, { status: 200 });
	} catch (error) {
		if (error instanceof InvalidWebhookSignature)
			return json({ code: 'invalid_signature', message: 'Invalid signature.' }, { status: 403 });
		if (error instanceof UnsupportedWebhookEvent)
			return json({ received: true, ignored: true }, { status: 202 });
		throw error;
	}
});
