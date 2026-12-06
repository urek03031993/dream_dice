import { api, requireMfa } from '$lib/server/http/api';
import { openRaffleSales } from '$lib/server/domain/raffles/service';

export const POST = api(async ({ locals, params }) =>
	openRaffleSales(locals.db, { actor: requireMfa(locals), raffleId: params.id! })
);
