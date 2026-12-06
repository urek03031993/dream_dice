import { z } from 'zod';
import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { calculateRaffleAward } from '$lib/server/domain/official-results/service';

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const b = parse(
			z.object({ force_recalculation_reason: z.string().optional().default('') }),
			await readJson(event.request)
		);
		return calculateRaffleAward(event.locals.db, {
			actor,
			raffleId: event.params.id!,
			forceRecalculationReason: b.force_recalculation_reason
		});
	},
	{ status: 201 }
);
