/** POST (multipart): the winner claims the prize with delivery details and an ID photo. */
import { api, formFile, formObject, parse, requireUser } from '$lib/server/http/api';
import { claimSchema } from '$lib/server/http/schemas';
import { claimPrize } from '$lib/server/domain/fulfilment/service';
import { ValidationError } from '$lib/server/common/errors';

export const POST = api(
	async (event) => {
		const user = requireUser(event.locals);
		const form = await event.request.formData();
		const body = parse(claimSchema, formObject(form));
		const identityDocument = await formFile(form, 'identity_document');
		if (!identityDocument)
			throw new ValidationError('Attach a photo of your ID.', { identity_document: 'required' });
		const fulfilment = await claimPrize(event.locals.db, {
			claimant: user,
			awardId: event.params.id!,
			deliveryCountry: body.delivery_country,
			recipientName: body.recipient_name,
			deliveryAddress: body.delivery_address,
			contactPhone: body.contact_phone,
			identityDocument
		});
		return { id: fulfilment.id, status: fulfilment.status, claimed_at: fulfilment.claimedAt };
	},
	{ status: 201 }
);
