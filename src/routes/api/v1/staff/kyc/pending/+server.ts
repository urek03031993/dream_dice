import { api, requireStaffMfa } from '$lib/server/http/api';
import { pendingKyc } from '$lib/server/domain/accounts/service';

export const GET = api(async ({ locals }) => {
	await requireStaffMfa(locals);
	return (await pendingKyc(locals.db)).map((p) => ({
		id: p.id,
		email: p.email,
		full_name: p.fullName,
		date_of_birth: p.dateOfBirth,
		country_code: p.countryCode,
		identity_document_type: p.identityDocumentType,
		identity_document_number: p.identityDocumentNumber,
		identity_document_id: p.identityDocumentId,
		kyc_submitted_at: p.kycSubmittedAt
	}));
});
