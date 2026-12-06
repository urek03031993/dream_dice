import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/http/api';
import { homeIndicators } from '$lib/server/domain/panel';
import { isStaff } from '$lib/server/domain/access';

export const load: PageServerLoad = async ({ locals }) => {
	const user = requireUser(locals);
	const data = await homeIndicators(locals.db, user, !!(await isStaff(locals.db, user)));
	return {
		...data,
		nextDraw: data.nextDraw && { ...data.nextDraw, drawAt: data.nextDraw.drawAt.toISOString() }
	};
};
