import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/http/api';
import { ticketsForBuyer } from '$lib/server/domain/ticketing/service';

export const load: PageServerLoad = async ({ locals }) => ({
	tickets: (await ticketsForBuyer(locals.db, requireUser(locals).id)).map(({ ticket, raffle }) => ({
		number: ticket.number,
		status: ticket.status,
		code: ticket.publicVerificationCode,
		raffle: raffle.publicName,
		drawAt: raffle.officialDrawAt.toISOString()
	}))
});
