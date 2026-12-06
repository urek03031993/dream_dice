import { api, parse, readJson, requireStaffMfa } from '$lib/server/http/api';
import { accountStatusSchema } from '$lib/server/http/schemas';
import { setAccountStatus } from '$lib/server/domain/accounts/service';
import { profileView } from '$lib/server/http/views';

export const POST = api(async (event) => {
	const actor = await requireStaffMfa(event.locals);
	const body = parse(accountStatusSchema, await readJson(event.request));
	return profileView(
		await setAccountStatus(event.locals.db, {
			profileId: event.params.profileId!,
			actor,
			status: body.status,
			reason: body.reason
		})
	);
});
