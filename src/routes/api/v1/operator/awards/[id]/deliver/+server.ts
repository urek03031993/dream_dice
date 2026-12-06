import { api, formFile, requireMfa } from '$lib/server/http/api';
import { confirmPrizeDelivery } from '$lib/server/domain/fulfilment/service';
import { ValidationError } from '$lib/server/common/errors';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const proof = await formFile(await event.request.formData(), 'proof_of_delivery');
	if (!proof)
		throw new ValidationError('Attach the proof of delivery.', { proof_of_delivery: 'required' });
	const f = await confirmPrizeDelivery(event.locals.db, {
		actor,
		awardId: event.params.id!,
		proofOfDelivery: proof
	});
	return { id: f.id, status: f.status, delivered_at: f.deliveredAt };
});
