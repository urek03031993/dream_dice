import { api, requireUser } from '$lib/server/http/api';
import { ticketsForBuyer } from '$lib/server/domain/ticketing/service';

export const GET = api(async ({ locals }) => ticketsForBuyer(locals.db, requireUser(locals).id));
