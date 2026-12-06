/** POST: refresh token → new access token. */
import { z } from 'zod';
import { api, parse, readJson } from '$lib/server/http/api';
import { createTokenClient } from '$lib/server/supabase/clients';
import { PermissionDenied } from '$lib/server/common/errors';

export const POST = api(async (event) => {
	const { refresh } = parse(
		z.object({ refresh: z.string().min(10) }),
		await readJson(event.request)
	);
	const { data, error } = await createTokenClient().auth.refreshSession({ refresh_token: refresh });
	if (error || !data.session) throw new PermissionDenied('Invalid refresh token.', 'invalid_token');
	return {
		access: data.session.access_token,
		refresh: data.session.refresh_token,
		expires_at: data.session.expires_at
	};
});
