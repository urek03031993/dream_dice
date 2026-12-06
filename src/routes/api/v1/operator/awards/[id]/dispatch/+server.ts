/** POST (multipart): dispatch with carrier, tracking and (international) customs document. */
import { api, formFile, formObject, parse, requireMfa } from '$lib/server/http/api';
import { dispatchSchema } from '$lib/server/http/schemas';
import { dispatchPrize } from '$lib/server/domain/fulfilment/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const form = await event.request.formData();
	const b = parse(dispatchSchema, formObject(form));
	const f = await dispatchPrize(event.locals.db, {
		actor,
		awardId: event.params.id!,
		carrierName: b.carrier_name,
		trackingNumber: b.tracking_number,
		customsDocument: await formFile(form, 'customs_document')
	});
	return { id: f.id, status: f.status, dispatched_at: f.dispatchedAt };
});
