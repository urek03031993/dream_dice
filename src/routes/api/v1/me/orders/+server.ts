import { api, requireUser } from '$lib/server/http/api';
import { ordersForBuyer } from '$lib/server/domain/ticketing/service';

export const GET = api(async ({ locals }) => ordersForBuyer(locals.db, requireUser(locals).id));
