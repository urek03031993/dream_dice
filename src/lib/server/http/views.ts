/** Response shapes shared by API routes. */
import type { PlayerProfile } from '../db/schema';
import { hasCurrentConsent } from '../domain/accounts/service';

export function profileView(profile: PlayerProfile) {
	return {
		id: profile.id,
		email: profile.email,
		full_name: profile.fullName,
		phone: profile.phone,
		date_of_birth: profile.dateOfBirth,
		country_code: profile.countryCode,
		account_status: profile.accountStatus,
		kyc_status: profile.kycStatus,
		kyc_rejection_reason: profile.kycRejectionReason,
		terms_version_accepted: profile.termsVersionAccepted,
		privacy_version_accepted: profile.privacyVersionAccepted,
		has_current_consent: hasCurrentConsent(profile),
		marketing_consent: profile.marketingConsent
	};
}
