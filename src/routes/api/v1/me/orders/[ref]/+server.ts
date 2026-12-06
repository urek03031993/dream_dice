import { api, requireUser } from '$lib/server/http/api';
import { orderForBuyer } from '$lib/server/domain/ticketing/service';

export const GET = api(async ({ locals, params }) =>
	orderForBuyer(locals.db, requireUser(locals), params.ref!)
);
