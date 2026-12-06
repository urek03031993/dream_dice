import { fail } from '@sveltejs/kit';
import type { Actions } from './$types';
import { action, formFile, formObject, parse, requireUser } from '$lib/server/http/api';
import { kycSchema } from '$lib/server/http/schemas';
import { submitKyc } from '$lib/server/domain/accounts/service';
import { uploadDocument } from '$lib/server/domain/compliance/documents';
import { inTransaction } from '$lib/server/db/tx';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const user = requireUser(locals);
		const form = await request.formData();
		const file = await formFile(form, 'identity_document');
		if (!file) return fail(400, { message: 'Adjuntá una foto de tu cédula o pasaporte.' });
		return action(async () => {
			const body = parse(kycSchema, formObject(form));
			await inTransaction(locals.db, async (tx) => {
				const document = await uploadDocument(tx, {
					...file,
					documentType: 'identity_document',
					bucket: 'kyc-documents',
					actor: user,
					ownerUserId: user.id,
					allowed: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
				});
				await submitKyc(tx, {
					user,
					dateOfBirth: body.date_of_birth,
					countryCode: body.country_code,
					identityDocumentType: body.identity_document_type,
					identityDocumentNumber: body.identity_document_number,
					identityDocumentId: document.id
				});
			});
			return {
				success:
					'Recibimos tus datos. Te avisamos en tu cuenta cuando estén revisados (suele ser en el día).'
			};
		});
	}
};
