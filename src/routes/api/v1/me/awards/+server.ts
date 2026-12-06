import { api, requireUser } from '$lib/server/http/api';
import { awardsForWinner } from '$lib/server/domain/official-results/service';

export const GET = api(async ({ locals }) => awardsForWinner(locals.db, requireUser(locals).id));
