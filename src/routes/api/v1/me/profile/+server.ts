/** GET: the player's profile. PATCH: contact details. */
import { z } from 'zod';
import { api, parse, readJson, requireUser } from '$lib/server/http/api';
import { getProfile, updateContactDetails } from '$lib/server/domain/accounts/service';
import { profileView } from '$lib/server/http/views';

export const GET = api(async ({ locals }) =>
	profileView(await getProfile(locals.db, requireUser(locals)))
);

export const PATCH = api(async (event) => {
	const user = requireUser(event.locals);
	const body = parse(
		z.object({
			full_name: z.string().trim().min(2).optional(),
			phone: z.string().trim().min(6).optional()
		}),
		await readJson(event.request)
	);
	return profileView(
		await updateContactDetails(event.locals.db, {
			user,
			fullName: body.full_name,
			phone: body.phone
		})
	);
});
