/** Daily: retention policy (same work as `pnpm ops:purge-personal-data`). */
import { api } from '$lib/server/http/api';
import { purgePersonalData } from '$lib/server/domain/accounts/retention';
import { requireCron } from '../guard';

export const POST = api(async ({ request, locals }) => {
	requireCron(request);
	return purgePersonalData(locals.db);
});
