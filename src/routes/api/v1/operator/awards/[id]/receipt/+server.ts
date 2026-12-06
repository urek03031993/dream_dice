import { z } from 'zod';
import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { verifyPrizeReceipt } from '$lib/server/domain/fulfilment/service';

export const POST = api(async (event) => {
	const actor = requireMfa(event.locals);
	const b = parse(
		z.object({ receipt_reference: z.string().trim().min(3) }),
		await readJson(event.request)
	);
	const f = await verifyPrizeReceipt(event.locals.db, {
		actor,
		awardId: event.params.id!,
		receiptReference: b.receipt_reference
	});
	return { id: f.id, receipt_verified_at: f.receiptVerifiedAt };
});
