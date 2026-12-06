/** POST (multipart): ingest the official result with its evidence file. */
import { z } from 'zod';
import { api, formFile, formObject, parse, requireMfa } from '$lib/server/http/api';
import { ingestOfficialResult, resultsOverview } from '$lib/server/domain/official-results/service';
import { ValidationError } from '$lib/server/common/errors';

export const GET = api(async ({ locals, params }) => {
	requireMfa(locals);
	return resultsOverview(locals.db, params.id!);
});

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const form = await event.request.formData();
		const b = parse(
			z.object({ source_url: z.url(), raw_value: z.string().trim().min(1) }),
			formObject(form)
		);
		const evidence = await formFile(form, 'evidence');
		if (!evidence)
			throw new ValidationError('Attach the official evidence.', { evidence: 'required' });
		return ingestOfficialResult(event.locals.db, {
			actor,
			raffleId: event.params.id!,
			sourceUrl: b.source_url,
			rawValue: b.raw_value,
			evidence
		});
	},
	{ status: 201 }
);
