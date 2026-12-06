import { api, parse, readJson, requireUser } from '$lib/server/http/api';
import { selfExclusionSchema } from '$lib/server/http/schemas';
import { activeSelfExclusion, selfExclude } from '$lib/server/domain/accounts/service';

export const GET = api(async ({ locals }) => ({
	active: (await activeSelfExclusion(locals.db, requireUser(locals).id)) ?? null
}));

export const POST = api(
	async (event) => {
		const user = requireUser(event.locals);
		const body = parse(selfExclusionSchema, await readJson(event.request));
		return selfExclude(event.locals.db, { user, days: body.days, reason: body.reason });
	},
	{ status: 201 }
);
