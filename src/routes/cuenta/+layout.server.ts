import type { LayoutServerLoad } from './$types';
import { requireLogin } from '$lib/server/http/session';
import { getProfile, hasCurrentConsent } from '$lib/server/domain/accounts/service';
import { getConfig } from '$lib/server/runtime';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	const user = requireLogin(locals, url);
	const profile = await getProfile(locals.db, user);
	const config = getConfig();
	return {
		profile: {
			id: profile.id,
			email: profile.email || user.email,
			fullName: profile.fullName,
			phone: profile.phone,
			dateOfBirth: profile.dateOfBirth,
			accountStatus: profile.accountStatus,
			kycStatus: profile.kycStatus,
			kycRejectionReason: profile.kycRejectionReason,
			hasCurrentConsent: hasCurrentConsent(profile),
			marketingConsent: profile.marketingConsent
		},
		versions: { terms: config.legalTermsVersion, privacy: config.privacyPolicyVersion }
	};
};
