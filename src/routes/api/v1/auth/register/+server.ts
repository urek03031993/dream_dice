/** POST: registers a player (Supabase Auth account + player profile). */
import { api, parse, readJson, throttle } from '$lib/server/http/api';
import { registerSchema } from '$lib/server/http/schemas';
import { createTokenClient } from '$lib/server/supabase/clients';
import { signUp } from '$lib/server/domain/accounts/auth';
import { createPlayerProfile, validateRegistration } from '$lib/server/domain/accounts/service';
import { getConfig } from '$lib/server/runtime';

export const POST = api(
	async (event) => {
		await throttle(event, 'registration', event.locals.meta.ipAddress ?? undefined);
		const body = parse(registerSchema, await readJson(event.request));
		const input = {
			email: body.email,
			password: body.password,
			fullName: body.full_name,
			phone: body.phone,
			dateOfBirth: body.date_of_birth,
			countryCode: body.country_code,
			termsVersion: body.terms_version,
			privacyVersion: body.privacy_version,
			marketingConsent: body.marketing_consent
		};
		validateRegistration(input);
		const { user, needsConfirmation } = await signUp(createTokenClient(), {
			email: body.email,
			password: body.password,
			redirectTo: `${getConfig().publicBaseUrl}/cuenta`
		});
		const profile = await createPlayerProfile(event.locals.db, user, input, event.locals.meta);
		return {
			id: profile.id,
			user_id: user.id,
			email: user.email,
			needs_email_confirmation: needsConfirmation
		};
	},
	{ status: 201 }
);
