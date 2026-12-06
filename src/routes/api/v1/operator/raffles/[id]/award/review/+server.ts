import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { awardReviewSchema } from '$lib/server/http/schemas';
import { reviewRaffleAward } from '$lib/server/domain/official-results/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const b = parse(awardReviewSchema, await readJson(event.request));
	return reviewRaffleAward(event.locals.db, {
		actor,
		raffleId: event.params.id!,
		awardId: b.award_id,
		approve: b.approve,
		reviewNote: b.reason
	});
});
