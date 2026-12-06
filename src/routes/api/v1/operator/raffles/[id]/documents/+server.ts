/** POST (multipart): uploads a compliance document for the raffle. */
import { z } from 'zod';
import { api, formFile, formObject, parse, requireMfa } from '$lib/server/http/api';
import { uploadRaffleDocument } from '$lib/server/domain/raffles/service';
import { documentTypes } from '$lib/server/db/schema';
import { ValidationError } from '$lib/server/common/errors';

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const form = await event.request.formData();
		const b = parse(
			z.object({ document_type: z.enum(documentTypes), expires_at: z.coerce.date().optional() }),
			formObject(form)
		);
		const file = await formFile(form, 'file');
		if (!file) throw new ValidationError('Attach the file.', { file: 'required' });
		return uploadRaffleDocument(event.locals.db, {
			actor,
			raffleId: event.params.id!,
			documentType: b.document_type,
			expiresAt: b.expires_at ?? null,
			...file
		});
	},
	{ status: 201 }
);
