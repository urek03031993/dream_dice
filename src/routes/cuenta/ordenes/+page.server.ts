import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/http/api';
import { ordersForBuyer } from '$lib/server/domain/ticketing/service';

export const load: PageServerLoad = async ({ locals }) => ({
	orders: (await ordersForBuyer(locals.db, requireUser(locals).id)).map(({ order, raffle }) => ({
		reference: order.publicReference,
		raffle: raffle.publicName,
		status: order.status,
		total: order.totalAmount,
		currency: order.currency,
		tickets: order.ticketCount,
		createdAt: order.createdAt.toISOString(),
		expiresAt: order.expiresAt.toISOString()
	}))
});
