import { api, throttle } from '$lib/server/http/api';
import { verifyTicketPublicly } from '$lib/server/domain/ticketing/service';

export const GET = api(async (event) => {
	await throttle(event, 'ticket_verification');
	return verifyTicketPublicly(event.locals.db, event.params.code!);
});
