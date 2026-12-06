import { api, requireUser } from '$lib/server/http/api';
import { exportPersonalData } from '$lib/server/domain/accounts/service';

export const GET = api(async ({ locals }) => exportPersonalData(locals.db, requireUser(locals)));
