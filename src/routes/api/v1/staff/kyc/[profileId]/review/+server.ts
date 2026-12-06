import { api, parse, readJson, requireStaffMfa } from '$lib/server/http/api';
import { reviewSchema } from '$lib/server/http/schemas';
import { reviewKyc } from '$lib/server/domain/accounts/service';
import { profileView } from '$lib/server/http/views';

export const POST = api(async (event) => {
	const reviewer = await requireStaffMfa(event.locals);
	const body = parse(reviewSchema, await readJson(event.request));
	return profileView(
		await reviewKyc(event.locals.db, {
			profileId: event.params.profileId!,
			reviewer,
			approve: body.approve,
			reason: body.reason
		})
	);
});
