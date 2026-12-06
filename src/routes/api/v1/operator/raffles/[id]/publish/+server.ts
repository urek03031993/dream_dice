import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { publishSchema } from '$lib/server/http/schemas';
import { publishRaffle } from '$lib/server/domain/raffles/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const b = parse(publishSchema, await readJson(event.request));
	return publishRaffle(event.locals.db, {
		actor,
		raffleId: event.params.id!,
		legalTermsDocumentId: b.legal_terms_document_id,
		regulatoryDocumentId: b.regulatory_document_id,
		drawRuleId: b.draw_rule_id,
		prizeIds: b.prize_ids
	});
});
