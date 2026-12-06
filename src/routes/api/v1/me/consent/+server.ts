import { api, parse, readJson, requireUser } from '$lib/server/http/api';
import { consentSchema } from '$lib/server/http/schemas';
import { recordConsent } from '$lib/server/domain/accounts/service';
import { profileView } from '$lib/server/http/views';

export const POST = api(async (event) => {
	const user = requireUser(event.locals);
	const body = parse(consentSchema, await readJson(event.request));
	return profileView(
		await recordConsent(event.locals.db, {
			user,
			termsVersion: body.terms_version,
			privacyVersion: body.privacy_version,
			marketingConsent: body.marketing_consent
		})
	);
});
