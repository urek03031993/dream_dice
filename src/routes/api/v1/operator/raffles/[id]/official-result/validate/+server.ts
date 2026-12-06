import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { validateResultSchema } from '$lib/server/http/schemas';
import { validateOfficialResult } from '$lib/server/domain/official-results/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const b = parse(validateResultSchema, await readJson(event.request));
	return validateOfficialResult(event.locals.db, {
		actor,
		raffleId: event.params.id!,
		expectedNormalizedValue: b.expected_normalized_value
	});
});
