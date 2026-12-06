import { api, requireMfa } from '$lib/server/http/api';
import { raffleDetail } from '$lib/server/domain/raffles/service';

export const GET = api(async ({ locals, params }) =>
	raffleDetail(locals.db, requireMfa(locals), params.id!)
);
