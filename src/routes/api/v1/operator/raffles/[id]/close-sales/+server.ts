import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { closeSalesSchema } from '$lib/server/http/schemas';
import { closeRaffleSales } from '$lib/server/domain/raffles/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const b = parse(closeSalesSchema, await readJson(event.request));
	return closeRaffleSales(event.locals.db, {
		actor,
		raffleId: event.params.id!,
		closingReason: b.closing_reason
	});
});
