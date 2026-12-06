import { api, parse, readJson, requireUser } from '$lib/server/http/api';
import { spendingLimitSchema } from '$lib/server/http/schemas';
import {
	effectiveLimits,
	listSpendingLimits,
	setSpendingLimit
} from '$lib/server/domain/accounts/service';

export const GET = api(async ({ locals, url }) => {
	const user = requireUser(locals);
	const currency = (url.searchParams.get('currency') ?? 'UYU').toUpperCase();
	const effective = await effectiveLimits(locals.db, user.id, currency);
	return {
		effective: Object.fromEntries(Object.entries(effective).map(([k, v]) => [k, v.toFixed(2)])),
		history: await listSpendingLimits(locals.db, user.id)
	};
});

export const POST = api(
	async (event) => {
		const user = requireUser(event.locals);
		const body = parse(spendingLimitSchema, await readJson(event.request));
		return setSpendingLimit(event.locals.db, {
			user,
			period: body.period,
			currency: body.currency,
			amount: body.amount
		});
	},
	{ status: 201 }
);
