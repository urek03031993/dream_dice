import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { drawRuleSchema } from '$lib/server/http/schemas';
import { addDrawRule, getRaffle } from '$lib/server/domain/raffles/service';

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const b = parse(drawRuleSchema, await readJson(event.request));
		const raffle = await getRaffle(event.locals.db, event.params.id!);
		return addDrawRule(event.locals.db, {
			actor,
			raffleId: raffle.id,
			officialSourceType: b.official_source_type,
			officialSourceName: b.official_source_name,
			officialSourceUrl: b.official_source_url,
			drawIdentifier: b.draw_identifier,
			scheduledDrawAt: raffle.officialDrawAt,
			sourceField: b.source_field,
			matchingMethod: b.matching_method,
			ruleDefinition: { digits: b.digits ?? raffle.ticketDigits },
			unsoldWinningNumberPolicy: b.unsold_winning_number_policy
		});
	},
	{ status: 201 }
);
