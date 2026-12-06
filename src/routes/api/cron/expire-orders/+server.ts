/** Every 5 minutes: releases expired reservations and closes raffles whose sales window ended. */
import { api } from '$lib/server/http/api';
import { expirePendingOrders } from '$lib/server/domain/ticketing/expiry';
import { closeRaffleSales, rafflesDueForClosing } from '$lib/server/domain/raffles/service';
import { inTransaction } from '$lib/server/db/tx';
import { requireCron } from '../guard';

export const POST = api(async ({ request, locals }) => {
	requireCron(request);
	const expired = await inTransaction(locals.db, (tx) => expirePendingOrders(tx, {}));
	const closed: string[] = [];
	for (const { id } of await rafflesDueForClosing(locals.db)) {
		await closeRaffleSales(locals.db, {
			actor: null,
			raffleId: id,
			closingReason: 'Sales window ended.',
			system: true
		});
		closed.push(id);
	}
	return { expired_orders: expired, closed_raffles: closed };
});
