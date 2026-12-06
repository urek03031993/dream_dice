/** POST: email + password → access and refresh tokens (for API clients). */
import { api, parse, readJson, throttle } from '$lib/server/http/api';
import { loginSchema } from '$lib/server/http/schemas';
import { createTokenClient } from '$lib/server/supabase/clients';
import { PermissionDenied } from '$lib/server/common/errors';

export const POST = api(async (event) => {
	await throttle(event, 'login', event.locals.meta.ipAddress ?? undefined);
	const body = parse(loginSchema, await readJson(event.request));
	const { data, error } = await createTokenClient().auth.signInWithPassword(body);
	if (error || !data.session)
		throw new PermissionDenied('Invalid email or password.', 'invalid_credentials');
	return {
		access: data.session.access_token,
		refresh: data.session.refresh_token,
		expires_at: data.session.expires_at,
		// Operator endpoints need an aal2 token: verify a TOTP code with Supabase MFA first.
		aal: 'aal1'
	};
});
