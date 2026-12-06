import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, throttle } from '$lib/server/http/api';
import { registerSchema } from '$lib/server/http/schemas';
import { supabaseOf } from '$lib/server/http/session';
import { signUp } from '$lib/server/domain/accounts/auth';
import { createPlayerProfile, validateRegistration } from '$lib/server/domain/accounts/service';
import { getConfig } from '$lib/server/runtime';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/cuenta');
	const config = getConfig();
	return { termsVersion: config.legalTermsVersion, privacyVersion: config.privacyPolicyVersion };
};

export const actions: Actions = {
	default: async (event) => {
		const raw = formObject(await event.request.formData());
		const result = await action(async () => {
			await throttle(event, 'registration', event.locals.meta.ipAddress ?? undefined);
			const body = parse(registerSchema, raw);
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
			const { user, needsConfirmation } = await signUp(supabaseOf(event.locals), {
				email: body.email,
				password: body.password,
				redirectTo: `${getConfig().publicBaseUrl}/auth/confirm?next=/cuenta`
			});
			await createPlayerProfile(event.locals.db, user, input, event.locals.meta);
			return { needsConfirmation };
		});
		if ('needsConfirmation' in (result ?? {})) {
			const { needsConfirmation } = result as { needsConfirmation: boolean };
			if (!needsConfirmation) redirect(303, '/cuenta/verificacion');
			return { success: 'Te enviamos un email para confirmar tu cuenta. Después podés ingresar.' };
		}
		const { password: _password, ...values } = raw;
		void _password;
		return { ...(result as object), values };
	}
};
