import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, requireUser } from '$lib/server/http/api';
import { selfExclusionSchema, spendingLimitSchema } from '$lib/server/http/schemas';
import {
	activeSelfExclusion,
	effectiveLimits,
	listSpendingLimits,
	selfExclude,
	setSpendingLimit
} from '$lib/server/domain/accounts/service';
import { getConfig } from '$lib/server/runtime';

export const load: PageServerLoad = async ({ locals }) => {
	const user = requireUser(locals);
	const effective = await effectiveLimits(locals.db, user.id, 'UYU');
	const exclusion = await activeSelfExclusion(locals.db, user.id);
	const now = new Date();
	return {
		effective: Object.fromEntries(
			Object.entries(effective).map(([k, v]) => [k, v.toFixed(2)])
		) as Record<string, string>,
		pending: (await listSpendingLimits(locals.db, user.id))
			.filter((l) => l.effectiveFrom > now && !l.supersededAt)
			.map((l) => ({ period: l.period, amount: l.amount, from: l.effectiveFrom.toISOString() })),
		exclusion: exclusion ? { endsAt: exclusion.endsAt?.toISOString() ?? null } : null,
		minDays: getConfig().minSelfExclusionDays,
		delayHours: getConfig().spendingLimitIncreaseDelayHours
	};
};

export const actions: Actions = {
	limit: async ({ request, locals }) => {
		const user = requireUser(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const body = parse(spendingLimitSchema, raw);
			const limit = await setSpendingLimit(locals.db, {
				user,
				period: body.period,
				currency: 'UYU',
				amount: body.amount
			});
			return {
				success:
					limit.effectiveFrom > new Date()
						? 'El cambio rige en 24 horas, como pide la regulación para subir o quitar límites.'
						: 'Límite aplicado.'
			};
		});
	},
	exclude: async ({ request, locals }) => {
		const user = requireUser(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const body = parse(selfExclusionSchema, raw);
			await selfExclude(locals.db, { user, days: body.days, reason: body.reason });
			return { success: 'Autoexclusión activada. No vas a poder comprar hasta que termine.' };
		});
	}
};
