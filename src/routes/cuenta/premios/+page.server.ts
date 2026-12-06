import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formFile, formObject, parse, requireUser } from '$lib/server/http/api';
import { claimSchema } from '$lib/server/http/schemas';
import { awardsForWinner } from '$lib/server/domain/official-results/service';
import { claimPrize, fulfilmentForClaimant } from '$lib/server/domain/fulfilment/service';

export const load: PageServerLoad = async ({ locals }) => {
	const user = requireUser(locals);
	const rows = await awardsForWinner(locals.db, user.id);
	return {
		awards: await Promise.all(
			rows.map(async ({ award, ticket, prize, raffle }) => {
				const fulfilment = await fulfilmentForClaimant(locals.db, user.id, award.id);
				return {
					id: award.id,
					status: award.status,
					deadline: award.claimDeadlineAt.toISOString(),
					ticket: ticket.number,
					prize: prize.title,
					raffle: raffle.publicName,
					countries: raffle.allowedDeliveryCountries,
					fulfilment: fulfilment && {
						status: fulfilment.status,
						carrier: fulfilment.carrierName,
						tracking: fulfilment.trackingNumber,
						receiptVerified: !!fulfilment.receiptVerifiedAt
					}
				};
			})
		)
	};
};

export const actions: Actions = {
	claim: async ({ request, locals }) => {
		const user = requireUser(locals);
		const form = await request.formData();
		const identityDocument = await formFile(form, 'identity_document');
		if (!identityDocument) return fail(400, { message: 'Adjuntá una foto de tu documento.' });
		return action(async () => {
			const body = parse(claimSchema, formObject(form));
			await claimPrize(locals.db, {
				claimant: user,
				awardId: String(form.get('award_id')),
				deliveryCountry: body.delivery_country,
				recipientName: body.recipient_name,
				deliveryAddress: body.delivery_address,
				contactPhone: body.contact_phone,
				identityDocument
			});
			return {
				success:
					'¡Listo! Recibimos tu reclamo. Para la entrega traé el comprobante original de tu pago.'
			};
		});
	}
};
