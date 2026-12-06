import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { action, formFile, formObject, parse, requireMfa } from '$lib/server/http/api';
import { requireStaff } from '$lib/server/domain/access';
import {
	confirmStatementLine,
	DEFAULT_MAPPINGS,
	importStatement,
	linesNeedingAttention,
	reconciliationQueue,
	reviewDeclaration,
	statementImportsList
} from '$lib/server/domain/payments/offline';
import { simulateReversal } from '$lib/server/domain/payments/service';
import { findOrderByReference } from '$lib/server/domain/panel';
import { documentById } from '$lib/server/domain/fulfilment/service';
import { getFileStore } from '$lib/server/supabase/storage';
import { offlinePaymentMethods, payments } from '$lib/server/db/schema';
import { ValidationError, NotFound } from '$lib/server/common/errors';
import { and, eq } from 'drizzle-orm';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = requireMfa(locals);
	await requireStaff(locals.db, actor);
	const queue = await reconciliationQueue(locals.db);
	return {
		queue: await Promise.all(
			queue.map(async ({ declaration: d, order }) => {
				const receipt = d.receiptDocumentId
					? await documentById(locals.db, d.receiptDocumentId)
					: null;
				return {
					id: d.id,
					method: d.method,
					reference: d.declaredReference,
					amount: d.declaredAmount,
					paidOn: d.declaredPaidOn,
					phone: d.payerPhone,
					order: {
						reference: order.publicReference,
						total: order.totalAmount,
						currency: order.currency,
						buyer: order.buyerName || order.buyerEmail,
						expiresAt: order.expiresAt.toISOString(),
						mine: order.buyerId === actor.id
					},
					receiptUrl: receipt ? await getFileStore().signedUrl(receipt.storageKey) : null
				};
			})
		),
		lines: (await linesNeedingAttention(locals.db)).map(({ line, importedBy, method }) => ({
			id: line.id,
			method,
			reference: line.reference,
			amount: line.amount,
			currency: line.currency,
			paidOn: line.paidOn,
			status: line.status,
			notes: line.matchNotes,
			mine: importedBy === actor.id
		})),
		imports: (await statementImportsList(locals.db)).map((i) => ({
			id: i.id,
			method: i.method,
			filename: i.filename,
			lines: i.lineCount,
			summary: i.summary,
			createdAt: i.createdAt.toISOString()
		})),
		methods: [...offlinePaymentMethods],
		mappings: DEFAULT_MAPPINGS
	};
};

export const actions: Actions = {
	review: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await requireStaff(locals.db, actor);
			const approve = raw.approve === 'true';
			await reviewDeclaration(locals.db, {
				declarationId: String(raw.declaration_id),
				reviewer: actor,
				approve,
				reason: String(raw.reason ?? '')
			});
			return { success: approve ? 'Pago aprobado: boletas emitidas.' : 'Comprobante rechazado.' };
		});
	},
	import: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const form = await request.formData();
		return action(async () => {
			await requireStaff(locals.db, actor);
			const b = parse(
				z.object({
					method: z.enum(offlinePaymentMethods),
					reference: z.string().optional(),
					amount: z.string().optional(),
					date: z.string().optional(),
					document: z.string().optional(),
					currency: z.string().optional()
				}),
				formObject(form)
			);
			const file = await formFile(form, 'statement');
			if (!file) throw new ValidationError('Adjuntá el extracto en CSV.');
			const mapping = Object.fromEntries(
				Object.entries({
					reference: b.reference,
					amount: b.amount,
					date: b.date,
					document: b.document,
					currency: b.currency
				}).filter(([, v]) => v)
			);
			const summary = await importStatement(locals.db, {
				actor,
				method: b.method,
				filename: file.filename,
				csvText: new TextDecoder().decode(file.bytes),
				mapping
			});
			return {
				success: `Extracto importado: ${summary.lines} líneas, ${summary.autoMatched} aprobadas, ${summary.partial} a confirmar, ${summary.unidentified} sin identificar, ${summary.duplicate} duplicadas.`
			};
		});
	},
	confirm: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await requireStaff(locals.db, actor);
			await confirmStatementLine(locals.db, {
				lineId: String(raw.line_id),
				actor,
				approve: raw.approve === 'true',
				reason: String(raw.reason ?? '')
			});
			return { success: 'Línea resuelta.' };
		});
	},
	reverse: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await requireStaff(locals.db, actor);
			const order = await findOrderByReference(locals.db, String(raw.order_reference ?? ''));
			if (!order) throw new NotFound('Orden no encontrada.');
			const [payment] = await locals.db
				.select()
				.from(payments)
				.where(and(eq(payments.orderId, order.id), eq(payments.status, 'approved')));
			if (!payment) throw new ValidationError('La orden no tiene un pago aprobado.');
			const outcome = raw.outcome === 'chargeback' ? 'chargeback' : 'refunded';
			await simulateReversal(locals.db, { paymentId: payment.id, outcome, actor });
			return { success: outcome === 'refunded' ? 'Reembolso aplicado.' : 'Contracargo aplicado.' };
		});
	}
};
