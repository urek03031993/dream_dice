import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { throttle } from '$lib/server/http/api';
import { verifyTicketPublicly } from '$lib/server/domain/ticketing/service';
import { DomainError } from '$lib/server/common/errors';

export const load: PageServerLoad = async (event) => {
	try {
		await throttle(event, 'ticket_verification');
		const result = await verifyTicketPublicly(event.locals.db, event.params.code);
		return { ...result, officialDrawAt: result.officialDrawAt.toISOString() };
	} catch (e) {
		if (e instanceof DomainError)
			error(
				e.status === 429 ? 429 : 404,
				e.status === 429
					? 'Demasiadas consultas. Probá en un rato.'
					: 'No encontramos una boleta con ese código.'
			);
		throw e;
	}
};
