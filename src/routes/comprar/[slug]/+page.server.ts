import { randomUUID } from 'node:crypto';
import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, requireUser, throttle } from '$lib/server/http/api';
import { checkoutSchema } from '$lib/server/http/schemas';
import { getPublicRaffle, mayAcceptSales, takenNumbers } from '$lib/server/domain/raffles/service';
import { createCheckout } from '$lib/server/domain/ticketing/service';
import { startProviderCheckout } from '$lib/server/domain/payments/service';
import { findProfile, hasCurrentConsent } from '$lib/server/domain/accounts/service';
import { getConfig } from '$lib/server/runtime';
import { offlinePaymentMethods } from '$lib/server/db/schema';
import { OFFLINE_METHOD_LABELS } from '$lib/server/domain/payments/offline';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const { raffle, prizes } = await getPublicRaffle(locals.db, params.slug);
	const profile = locals.user ? await findProfile(locals.db, locals.user.id) : undefined;
	const config = getConfig();
	const blockers: string[] = [];
	if (!locals.user) blockers.push('login');
	else if (!profile || profile.kycStatus !== 'verified') blockers.push('kyc');
	if (profile && !hasCurrentConsent(profile)) blockers.push('consent');
	if (profile && profile.accountStatus !== 'active') blockers.push('account');
	return {
		raffle: {
			id: raffle.id,
			slug: raffle.publicSlug,
			name: raffle.publicName,
			price: raffle.ticketPrice,
			currency: raffle.currency,
			digits: raffle.ticketDigits,
			capacity: raffle.totalTicketCapacity,
			drawAt: raffle.officialDrawAt.toISOString(),
			open: mayAcceptSales(raffle)
		},
		prizes: prizes.map((p) => p.title),
		taken: mayAcceptSales(raffle) ? await takenNumbers(locals.db, raffle.id) : [],
		preselected: (url.searchParams.get('numeros') ?? '').split(',').filter((n) => /^\d+$/.test(n)),
		blockers,
		maxTickets: config.maxTicketsPerOrder,
		mercadoPago: !!config.mercadoPago.accessToken,
		offlineMethods: offlinePaymentMethods.map((id) => ({ id, label: OFFLINE_METHOD_LABELS[id] })),
		idempotencyKey: randomUUID()
	};
};

export const actions: Actions = {
	default: async (event) => {
		const buyer = requireUser(event.locals);
		const raw = formObject(await event.request.formData());
		let destination: string | null = null;
		const result = await action(async () => {
			await throttle(event, 'checkout');
			const body = parse(checkoutSchema, raw);
			const checkout = await createCheckout(event.locals.db, {
				raffleId: body.raffle_id,
				buyer,
				quantity: body.quantity,
				selectedNumbers: body.selected_numbers,
				idempotencyKey: body.idempotency_key,
				provider: body.provider,
				offlineMethod: body.offline_method ?? null,
				meta: event.locals.meta
			});
			const orderPage = `/cuenta/ordenes/${checkout.order.publicReference}`;
			destination =
				checkout.payment.provider === 'manual' || checkout.order.status !== 'pending_payment'
					? orderPage
					: await startProviderCheckout(event.locals.db, checkout.payment.id);
			return null;
		});
		if (destination) redirect(303, destination);
		return { ...(result as object), values: raw };
	}
};
