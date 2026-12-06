/** POST (multipart): declares an offline payment reference, optionally with the receipt photo. */
import { api, formFile, formObject, parse, requireUser, throttle } from '$lib/server/http/api';
import { declarationSchema } from '$lib/server/http/schemas';
import { orderForBuyer } from '$lib/server/domain/ticketing/service';
import { declarePayment } from '$lib/server/domain/payments/offline';

export const POST = api(
	async (event) => {
		const user = requireUser(event.locals);
		await throttle(event, 'declaration');
		const form = await event.request.formData();
		const body = parse(declarationSchema, formObject(form));
		const { order } = await orderForBuyer(event.locals.db, user, event.params.ref!);
		return declarePayment(event.locals.db, {
			buyer: user,
			orderId: order.id,
			reference: body.reference,
			amount: body.amount,
			paidOn: body.paid_on,
			payerPhone: body.payer_phone,
			receipt: await formFile(form, 'receipt')
		});
	},
	{ status: 201 }
);
