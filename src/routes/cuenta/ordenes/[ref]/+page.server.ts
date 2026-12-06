import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formFile, formObject, parse, requireUser, throttle } from '$lib/server/http/api';
import { declarationSchema } from '$lib/server/http/schemas';
import { cancelOrder, orderForBuyer } from '$lib/server/domain/ticketing/service';
import { declarePayment, offlineInstructions } from '$lib/server/domain/payments/offline';
import { startProviderCheckout } from '$lib/server/domain/payments/service';

export const load: PageServerLoad = async ({ locals, params }) => {
	const user = requireUser(locals);
	const { order, raffle, tickets, payments, declarations } = await orderForBuyer(
		locals.db,
		user,
		params.ref
	);
	const payment = payments.at(-1);
	return {
		order: {
			id: order.id,
			reference: order.publicReference,
			status: order.status,
			total: order.totalAmount,
			currency: order.currency,
			expiresAt: order.expiresAt.toISOString(),
			paidAt: order.paidAt?.toISOString() ?? null
		},
		raffle: {
			name: raffle.publicName,
			slug: raffle.publicSlug,
			drawAt: raffle.officialDrawAt.toISOString()
		},
		tickets: tickets.map((t) => ({
			number: t.number,
			status: t.status,
			code: t.publicVerificationCode
		})),
		payment: payment
			? { provider: payment.provider, status: payment.status, method: payment.offlineMethod }
			: null,
		instructions:
			payment?.provider === 'manual' && payment.offlineMethod && order.status === 'pending_payment'
				? offlineInstructions(payment.offlineMethod, order)
				: null,
		declarations: declarations.map((d) => ({
			reference: d.declaredReference,
			amount: d.declaredAmount,
			paidOn: d.declaredPaidOn,
			status: d.status,
			reason: d.rejectionReason,
			createdAt: d.createdAt.toISOString()
		}))
	};
};

export const actions: Actions = {
	declare: async (event) => {
		const user = requireUser(event.locals);
		const form = await event.request.formData();
		return action(async () => {
			await throttle(event, 'declaration');
			const body = parse(declarationSchema, formObject(form));
			const { order } = await orderForBuyer(event.locals.db, user, event.params.ref);
			await declarePayment(event.locals.db, {
				buyer: user,
				orderId: order.id,
				reference: body.reference,
				amount: body.amount,
				paidOn: body.paid_on,
				payerPhone: body.payer_phone,
				receipt: await formFile(form, 'receipt')
			});
			return {
				success: 'Recibimos tu comprobante. Cuando confirmemos el pago, tu boleta aparece acá.'
			};
		});
	},
	cancel: async ({ locals, params }) => {
		const user = requireUser(locals);
		return action(async () => {
			const { order } = await orderForBuyer(locals.db, user, params.ref);
			await cancelOrder(locals.db, { buyer: user, orderId: order.id });
			return { success: 'Cancelaste la orden y liberamos los números.' };
		});
	},
	pay: async ({ locals, params }) => {
		const user = requireUser(locals);
		const { payments } = await orderForBuyer(locals.db, user, params.ref);
		const payment = payments.at(-1);
		let url: string | null = null;
		const result = await action(async () => {
			url = payment ? await startProviderCheckout(locals.db, payment.id) : null;
			return null;
		});
		if (url) redirect(303, url);
		return result;
	}
};
