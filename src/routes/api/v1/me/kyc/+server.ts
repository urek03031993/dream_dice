/** POST (multipart): KYC submission with an optional document photo. */
import { api, formFile, formObject, parse, requireUser } from '$lib/server/http/api';
import { kycSchema } from '$lib/server/http/schemas';
import { submitKyc } from '$lib/server/domain/accounts/service';
import { uploadDocument } from '$lib/server/domain/compliance/documents';
import { inTransaction } from '$lib/server/db/tx';
import { profileView } from '$lib/server/http/views';

export const POST = api(async (event) => {
	const user = requireUser(event.locals);
	const form = await event.request.formData();
	const body = parse(kycSchema, formObject(form));
	const file = await formFile(form, 'identity_document');
	const profile = await inTransaction(event.locals.db, async (tx) => {
		const document = file
			? await uploadDocument(tx, {
					...file,
					documentType: 'identity_document',
					bucket: 'kyc-documents',
					actor: user,
					ownerUserId: user.id,
					allowed: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
				})
			: null;
		return submitKyc(tx, {
			user,
			dateOfBirth: body.date_of_birth,
			countryCode: body.country_code,
			identityDocumentType: body.identity_document_type,
			identityDocumentNumber: body.identity_document_number,
			identityDocumentId: document?.id ?? null
		});
	});
	return profileView(profile);
});
