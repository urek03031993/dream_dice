/**
 * Offline payments (Redpagos, Abitab, bank transfer, OCA, Prex): the payment is
 * verified BEFORE any ticket is issued.
 *
 * 1. The player declares the reference, amount and date (and may attach the receipt).
 *    A reference can be used once per method; reuse raises an alert.
 * 2. Staff reconcile it against money that really arrived: manually from the queue,
 *    or by importing the collector/bank statement (CSV).
 *    - exact reference + exact amount + date inside the order window → auto-approved;
 *    - partial match → a second staff member (not the importer) confirms;
 *    - no match → posted to `unidentified_receipts` with an alert, never a ticket.
 * 3. Approval and rejection go through `applyPaymentEvent`, like a webhook.
 */
import Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Conflict, NotFound, PermissionDenied, ValidationError } from '../../common/errors';
import { sha256Hex } from '../../common/hashing';
import { localDate } from '../../common/time';
import { inTransaction, lockForUpdate, type Executor, type Tx } from '../../db/tx';
import {
	offlinePaymentMethods,
	orders,
	paymentDeclarations,
	payments,
	playerProfiles,
	statementImports,
	statementLines,
	type OfflinePaymentMethod,
	type PaymentDeclaration,
	type StatementLine
} from '../../db/schema';
import { documentHash } from '../accounts/service';
import { recordEvent } from '../audit/service';
import { raiseAlert } from '../compliance/service';
import { uploadDocument } from '../compliance/documents';
import { postTransaction } from '../ledger/service';
import type { Actor } from '../types';
import { applyPaymentEvent } from './apply';

export const OFFLINE_METHOD_LABELS: Record<OfflinePaymentMethod, string> = {
	redpagos: 'Redpagos',
	abitab: 'Abitab',
	bank_transfer: 'Transferencia bancaria (Itaú, BROU, Santander)',
	oca: 'OCA',
	prex: 'Prex'
};

/** Uppercase letters and digits only: "rp-00 1234" and "RP001234" are the same reference. */
export function normalizeReference(value: string): string {
	return value.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** Payment instructions shown to the player after an offline checkout. */
export function offlineInstructions(
	method: OfflinePaymentMethod,
	order: { publicReference: string; totalAmount: string; currency: string; expiresAt: Date }
) {
	const common = {
		method,
		label: OFFLINE_METHOD_LABELS[method],
		orderReference: order.publicReference,
		amount: order.totalAmount,
		currency: order.currency,
		deadline: order.expiresAt
	};
	const steps: Record<OfflinePaymentMethod, string[]> = {
		redpagos: [
			'Acercate a cualquier local Redpagos con tu cédula.',
			`Pagá a "Dream Dice" indicando la orden ${order.publicReference}.`,
			'Guardá el talón: lo vas a necesitar si ganás.'
		],
		abitab: [
			'Acercate a cualquier local Abitab con tu cédula.',
			`Pagá a "Dream Dice" indicando la orden ${order.publicReference}.`,
			'Guardá el talón: lo vas a necesitar si ganás.'
		],
		bank_transfer: [
			'Transferí desde una cuenta a tu nombre (Itaú, BROU o Santander).',
			`Poné ${order.publicReference} en el concepto de la transferencia.`,
			'Guardá el comprobante: lo vas a necesitar si ganás.'
		],
		oca: [
			'Pagá con OCA a "Dream Dice" desde la app o un local OCA.',
			`Indicá la orden ${order.publicReference}.`,
			'Guardá el comprobante: lo vas a necesitar si ganás.'
		],
		prex: [
			'Enviá el pago desde tu cuenta Prex a "Dream Dice".',
			`Poné ${order.publicReference} en el mensaje.`,
			'Guardá el comprobante: lo vas a necesitar si ganás.'
		]
	};
	return { ...common, steps: steps[method] };
}

// --- Declaration ---------------------------------------------------------------

export interface DeclarationInput {
	buyer: Actor;
	orderId: string;
	reference: string;
	amount: Decimal.Value;
	paidOn: string;
	payerPhone?: string;
	receipt?: { bytes: Uint8Array; filename: string; contentType: string } | null;
}

export async function declarePayment(
	executor: Executor,
	input: DeclarationInput
): Promise<PaymentDeclaration> {
	const normalized = normalizeReference(input.reference);
	if (normalized.length < 4) {
		throw new ValidationError('Enter the payment reference printed on the receipt.', {
			reference: 'invalid'
		});
	}
	const amount = new Decimal(input.amount);
	if (amount.lte(0) || amount.decimalPlaces() > 2) {
		throw new ValidationError('Enter the amount you paid.', { amount: 'invalid' });
	}
	if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn) || input.paidOn > localDate()) {
		throw new ValidationError('Enter the date you paid.', { paid_on: 'invalid' });
	}

	// A reused reference raises an alert that must survive the refused declaration,
	// so it is recorded after the transaction rolls back.
	let duplicate: Parameters<typeof raiseAlert>[1] | null = null;
	try {
		return await declareInTransaction();
	} catch (error) {
		if (duplicate) await raiseAlert(executor, duplicate);
		throw error;
	}

	function declareInTransaction() {
		return inTransaction(executor, async (tx) => {
			const order = await lockForUpdate(tx, orders, input.orderId);
			if (!order || order.buyerId !== input.buyer.id) throw new NotFound('Order not found.');
			if (order.status !== 'pending_payment') {
				throw new Conflict('This order is not awaiting payment.');
			}
			const [payment] = await tx
				.select()
				.from(payments)
				.where(
					and(
						eq(payments.orderId, order.id),
						eq(payments.provider, 'manual'),
						eq(payments.status, 'pending')
					)
				);
			if (!payment?.offlineMethod) throw new Conflict('This order is not an offline payment.');
			const [pending] = await tx
				.select({ id: paymentDeclarations.id })
				.from(paymentDeclarations)
				.where(
					and(eq(paymentDeclarations.orderId, order.id), eq(paymentDeclarations.status, 'pending'))
				);
			if (pending) throw new Conflict('A payment is already declared and waiting for review.');

			const [used] = await tx
				.select()
				.from(paymentDeclarations)
				.where(
					and(
						eq(paymentDeclarations.method, payment.offlineMethod),
						eq(paymentDeclarations.normalizedReference, normalized)
					)
				);
			if (used) {
				duplicate = {
					kind: 'duplicate_payment_reference',
					userId: input.buyer.id,
					order,
					currency: order.currency,
					amount,
					details: {
						method: payment.offlineMethod,
						reference: normalized,
						first_order_id: used.orderId
					}
				};
				throw new Conflict('That payment reference was already used.');
			}

			let receiptDocumentId: string | null = null;
			if (input.receipt) {
				const document = await uploadDocument(tx, {
					...input.receipt,
					documentType: 'payment_receipt',
					bucket: 'payment-receipts',
					actor: input.buyer,
					ownerUserId: input.buyer.id,
					allowed: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
					metadata: { order_id: order.id }
				});
				receiptDocumentId = document.id;
			}

			const [declaration] = await tx
				.insert(paymentDeclarations)
				.values({
					orderId: order.id,
					paymentId: payment.id,
					method: payment.offlineMethod,
					declaredReference: input.reference.trim(),
					normalizedReference: normalized,
					declaredAmount: amount.toFixed(2),
					declaredPaidOn: input.paidOn,
					payerPhone: input.payerPhone?.trim() ?? '',
					receiptDocumentId
				})
				.returning();
			await recordEvent(tx, {
				action: 'payment.declared',
				targetType: 'payment_declaration',
				targetId: declaration.id,
				actor: input.buyer,
				raffleId: order.raffleId,
				payload: {
					method: payment.offlineMethod,
					reference: normalized,
					amount: amount.toFixed(2),
					paid_on: input.paidOn
				}
			});
			return declaration;
		});
	}
}

// --- Manual reconciliation ----------------------------------------------------------

async function loadDeclaration(tx: Tx, declarationId: string) {
	const declaration = await lockForUpdate(tx, paymentDeclarations, declarationId);
	if (!declaration) throw new NotFound('Declaration not found.');
	const [order] = await tx.select().from(orders).where(eq(orders.id, declaration.orderId));
	const [payment] = await tx.select().from(payments).where(eq(payments.id, declaration.paymentId));
	return { declaration, order, payment };
}

/** Separation of duties: the reconciler can never be the buyer. */
function assertNotBuyer(actor: Actor, buyerId: string) {
	if (actor.id === buyerId) {
		throw new PermissionDenied('You cannot reconcile your own payment.', 'separation_of_duties');
	}
}

export async function reviewDeclaration(
	executor: Executor,
	input: {
		declarationId: string;
		reviewer: Actor;
		approve: boolean;
		reason?: string;
		statementLineId?: string | null;
	}
): Promise<PaymentDeclaration> {
	return inTransaction(executor, async (tx) => {
		const { declaration, order, payment } = await loadDeclaration(tx, input.declarationId);
		if (declaration.status !== 'pending')
			throw new Conflict('This declaration was already reviewed.');
		assertNotBuyer(input.reviewer, order.buyerId);
		const reason = input.reason?.trim() ?? '';
		if (!input.approve && !reason) {
			throw new ValidationError('A reason is required to reject.', { reason: 'required' });
		}
		if (input.approve && !new Decimal(declaration.declaredAmount).eq(order.totalAmount)) {
			throw new ValidationError(
				'The declared amount differs from the order total; reject it and ask the player to pay the difference.'
			);
		}
		const error = await applyPaymentEvent(tx, {
			payment,
			outcome: input.approve ? 'approved' : 'rejected',
			providerPaymentId: `${declaration.method}:${declaration.normalizedReference}`,
			actor: input.reviewer,
			actorType: 'user',
			source: {
				declaration_id: declaration.id,
				statement_line_id: input.statementLineId ?? null,
				reason
			}
		});
		if (error) throw new Conflict(error);
		const [updated] = await tx
			.update(paymentDeclarations)
			.set({
				status: input.approve ? 'approved' : 'rejected',
				reviewedBy: input.reviewer.id,
				reviewedAt: new Date(),
				rejectionReason: input.approve ? '' : reason,
				statementLineId: input.statementLineId ?? declaration.statementLineId
			})
			.where(eq(paymentDeclarations.id, declaration.id))
			.returning();
		return updated;
	});
}

/** The reconciliation queue: pending declarations with their order. */
export async function reconciliationQueue(executor: Executor) {
	return executor
		.select({
			declaration: paymentDeclarations,
			order: {
				id: orders.id,
				publicReference: orders.publicReference,
				totalAmount: orders.totalAmount,
				currency: orders.currency,
				expiresAt: orders.expiresAt,
				createdAt: orders.createdAt,
				buyerId: orders.buyerId,
				buyerEmail: orders.buyerEmailSnapshot,
				buyerName: orders.buyerFullNameSnapshot
			}
		})
		.from(paymentDeclarations)
		.innerJoin(orders, eq(orders.id, paymentDeclarations.orderId))
		.where(eq(paymentDeclarations.status, 'pending'))
		.orderBy(asc(paymentDeclarations.createdAt));
}

// --- Statement import ---------------------------------------------------------------

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, `,` or `;` separators. */
export function parseCsv(text: string): string[][] {
	const clean = text.replace(/^\uFEFF/, '');
	const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
	const separator =
		(firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < clean.length; i++) {
		const char = clean[i];
		if (quoted) {
			if (char === '"' && clean[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') {
				quoted = false;
			} else {
				field += char;
			}
		} else if (char === '"') {
			quoted = true;
		} else if (char === separator) {
			row.push(field);
			field = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && clean[i + 1] === '\n') i++;
			row.push(field);
			if (row.some((value) => value.trim() !== '')) rows.push(row);
			row = [];
			field = '';
		} else {
			field += char;
		}
	}
	row.push(field);
	if (row.some((value) => value.trim() !== '')) rows.push(row);
	return rows;
}

/** "1.234,56", "1,234.56", "1234.56" or "1234" → Decimal. */
export function parseAmount(raw: string): Decimal {
	let value = raw.replace(/[^\d,.-]/g, '');
	const lastComma = value.lastIndexOf(',');
	const lastDot = value.lastIndexOf('.');
	if (lastComma > lastDot) value = value.replace(/\./g, '').replace(',', '.');
	else value = value.replace(/,/g, '');
	const amount = new Decimal(value || 'NaN');
	if (!amount.isFinite()) throw new ValidationError(`Invalid amount: ${raw}`);
	return amount;
}

/** "2026-11-14", "14/11/2026" or "14-11-2026" → "2026-11-14". */
export function parseStatementDate(raw: string): string {
	const value = raw.trim();
	let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
	if (match) return `${match[1]}-${match[2]}-${match[3]}`;
	match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(value);
	if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
	throw new ValidationError(`Invalid date: ${raw}`);
}

export interface ColumnMapping {
	reference: string;
	amount: string;
	date: string;
	currency?: string;
	document?: string;
}

/** Default column names per source; staff can override them on upload. */
export const DEFAULT_MAPPINGS: Record<OfflinePaymentMethod, ColumnMapping> = {
	redpagos: { reference: 'referencia', amount: 'importe', date: 'fecha', document: 'cedula' },
	abitab: { reference: 'referencia', amount: 'importe', date: 'fecha', document: 'documento' },
	bank_transfer: { reference: 'concepto', amount: 'monto', date: 'fecha', currency: 'moneda' },
	oca: { reference: 'referencia', amount: 'importe', date: 'fecha' },
	prex: { reference: 'mensaje', amount: 'monto', date: 'fecha' }
};

export interface ImportSummary {
	importId: string;
	lines: number;
	autoMatched: number;
	partial: number;
	unidentified: number;
	duplicate: number;
}

async function findDeclarationFor(
	tx: Tx,
	method: OfflinePaymentMethod,
	line: {
		normalizedReference: string;
		amount: Decimal;
		paidOn: string;
		payerDocumentHash: string | null;
	}
) {
	// 1. Same reference (the player may have declared it, or put the order number as reference).
	const byReference = await tx
		.select({ declaration: paymentDeclarations, order: orders })
		.from(paymentDeclarations)
		.innerJoin(orders, eq(orders.id, paymentDeclarations.orderId))
		.where(
			and(
				eq(paymentDeclarations.method, method),
				eq(paymentDeclarations.normalizedReference, line.normalizedReference)
			)
		);
	if (byReference.length) return { ...byReference[0], matchedBy: 'reference' as const };

	// 2. The order's public reference written in the concept / message.
	const byOrder = await tx
		.select({ declaration: paymentDeclarations, order: orders })
		.from(paymentDeclarations)
		.innerJoin(orders, eq(orders.id, paymentDeclarations.orderId))
		.where(
			and(
				eq(paymentDeclarations.method, method),
				eq(paymentDeclarations.status, 'pending'),
				sql`${line.normalizedReference} like '%' || replace(${orders.publicReference}, '-', '') || '%'`
			)
		)
		.limit(1);
	if (byOrder.length) return { ...byOrder[0], matchedBy: 'order_reference' as const };

	// 3. The payer's national ID (blind index) and the exact amount on a pending declaration.
	if (line.payerDocumentHash) {
		const byDocument = await tx
			.select({ declaration: paymentDeclarations, order: orders })
			.from(paymentDeclarations)
			.innerJoin(orders, eq(orders.id, paymentDeclarations.orderId))
			.innerJoin(playerProfiles, eq(playerProfiles.userId, orders.buyerId))
			.where(
				and(
					eq(paymentDeclarations.method, method),
					eq(paymentDeclarations.status, 'pending'),
					eq(playerProfiles.identityDocumentHash, line.payerDocumentHash),
					eq(orders.totalAmount, line.amount.toFixed(2))
				)
			)
			.limit(1);
		if (byDocument.length) return { ...byDocument[0], matchedBy: 'document' as const };
	}
	return null;
}

function insideOrderWindow(paidOn: string, order: { createdAt: Date; expiresAt: Date }) {
	return paidOn >= localDate(order.createdAt) && paidOn <= localDate(order.expiresAt);
}

export async function importStatement(
	executor: Executor,
	input: {
		actor: Actor;
		method: OfflinePaymentMethod;
		filename: string;
		csvText: string;
		mapping?: Partial<ColumnMapping>;
		defaultCurrency?: string;
	}
): Promise<ImportSummary> {
	if (!offlinePaymentMethods.includes(input.method)) {
		throw new ValidationError('Unknown payment source.', { method: 'invalid' });
	}
	const mapping = { ...DEFAULT_MAPPINGS[input.method], ...input.mapping } as ColumnMapping;
	const rows = parseCsv(input.csvText);
	if (rows.length < 2) throw new ValidationError('The statement has no lines.');
	const headers = rows[0].map((h) => h.trim().toLowerCase());
	const column = (name: string | undefined) => (name ? headers.indexOf(name.toLowerCase()) : -1);
	const idx = {
		reference: column(mapping.reference),
		amount: column(mapping.amount),
		date: column(mapping.date),
		currency: column(mapping.currency),
		document: column(mapping.document)
	};
	for (const key of ['reference', 'amount', 'date'] as const) {
		if (idx[key] < 0) {
			throw new ValidationError(`Column "${mapping[key]}" not found in the statement.`, {
				mapping: key
			});
		}
	}
	const digest = sha256Hex(input.csvText);

	return inTransaction(executor, async (tx) => {
		const [already] = await tx
			.select({ id: statementImports.id })
			.from(statementImports)
			.where(eq(statementImports.sha256, digest));
		if (already) throw new Conflict('This statement was already imported.');

		const [imported] = await tx
			.insert(statementImports)
			.values({
				method: input.method,
				filename: input.filename.slice(0, 512),
				sha256: digest,
				importedBy: input.actor.id,
				columnMapping: mapping as unknown as Record<string, string>,
				lineCount: rows.length - 1
			})
			.returning();
		const summary: ImportSummary = {
			importId: imported.id,
			lines: rows.length - 1,
			autoMatched: 0,
			partial: 0,
			unidentified: 0,
			duplicate: 0
		};

		for (let i = 1; i < rows.length; i++) {
			const row = rows[i];
			const raw = Object.fromEntries(headers.map((h, j) => [h, row[j] ?? '']));
			const reference = (row[idx.reference] ?? '').trim();
			const amount = parseAmount(row[idx.amount] ?? '');
			const paidOn = parseStatementDate(row[idx.date] ?? '');
			const currency = (
				(idx.currency >= 0 ? row[idx.currency] : '') ||
				input.defaultCurrency ||
				'UYU'
			)
				.trim()
				.toUpperCase()
				.replace('$U', 'UYU')
				.slice(0, 3);
			const document = idx.document >= 0 ? (row[idx.document] ?? '').trim() : '';
			const line = {
				normalizedReference: normalizeReference(reference),
				amount,
				paidOn,
				payerDocumentHash: document ? documentHash(document) : null
			};

			const match = await findDeclarationFor(tx, input.method, line);
			let status: StatementLine['status'];
			let notes = '';
			if (!match) {
				status = 'unidentified';
			} else if (match.declaration.status !== 'pending' || match.declaration.statementLineId) {
				status = 'duplicate';
				notes = `Reference already reconciled on order ${match.order.publicReference}.`;
			} else {
				const exact =
					match.matchedBy === 'reference' &&
					amount.eq(match.order.totalAmount) &&
					amount.eq(match.declaration.declaredAmount) &&
					currency === match.order.currency &&
					insideOrderWindow(paidOn, match.order) &&
					match.order.status === 'pending_payment' &&
					match.order.buyerId !== input.actor.id;
				status = exact ? 'auto_matched' : 'partial_match';
				if (!exact) {
					const reasons = [];
					if (match.matchedBy !== 'reference') reasons.push(`matched by ${match.matchedBy}`);
					if (!amount.eq(match.order.totalAmount))
						reasons.push(`amount ${amount.toFixed(2)} ≠ ${match.order.totalAmount}`);
					if (currency !== match.order.currency) reasons.push(`currency ${currency}`);
					if (!insideOrderWindow(paidOn, match.order))
						reasons.push(`date ${paidOn} outside the order window`);
					if (match.order.status !== 'pending_payment')
						reasons.push(`order is ${match.order.status}`);
					if (match.order.buyerId === input.actor.id) reasons.push('importer is the buyer');
					notes = reasons.join('; ');
				}
			}

			const [stored] = await tx
				.insert(statementLines)
				.values({
					importId: imported.id,
					lineNumber: i,
					reference,
					normalizedReference: line.normalizedReference,
					amount: amount.toFixed(2),
					currency,
					paidOn,
					payerDocumentHash: line.payerDocumentHash,
					raw,
					status,
					matchedDeclarationId: match?.declaration.id ?? null,
					matchNotes: notes
				})
				.returning();

			if (status === 'auto_matched' && match) {
				await reviewDeclarationAsSystem(tx, match.declaration.id, stored.id, input.actor);
				summary.autoMatched++;
			} else if (status === 'partial_match') {
				summary.partial++;
			} else if (status === 'duplicate') {
				summary.duplicate++;
				await raiseAlert(tx, {
					kind: 'duplicate_payment_reference',
					currency,
					amount,
					details: {
						statement_line_id: stored.id,
						reference: line.normalizedReference,
						note: notes
					}
				});
			} else {
				summary.unidentified++;
				await postUnidentified(tx, stored);
			}
		}

		await tx
			.update(statementImports)
			.set({ summary: { ...summary, importId: undefined } as unknown as Record<string, number> })
			.where(eq(statementImports.id, imported.id));
		await recordEvent(tx, {
			action: 'payment.statement_imported',
			targetType: 'statement_import',
			targetId: imported.id,
			actor: input.actor,
			payload: { method: input.method, sha256: digest, ...summary }
		});
		return summary;
	});
}

/** Exact matches are approved by the import itself (the importer is recorded, never the buyer). */
async function reviewDeclarationAsSystem(
	tx: Tx,
	declarationId: string,
	lineId: string,
	importer: Actor
) {
	const { declaration, payment } = await loadDeclaration(tx, declarationId);
	const error = await applyPaymentEvent(tx, {
		payment,
		outcome: 'approved',
		providerPaymentId: `${declaration.method}:${declaration.normalizedReference}`,
		actorType: 'system',
		source: { declaration_id: declaration.id, statement_line_id: lineId, imported_by: importer.id }
	});
	if (error) throw new Conflict(error);
	await tx
		.update(paymentDeclarations)
		.set({ status: 'approved', reviewedAt: new Date(), reviewedBy: null, statementLineId: lineId })
		.where(eq(paymentDeclarations.id, declaration.id));
	await tx
		.update(statementLines)
		.set({ confirmedAt: new Date() })
		.where(eq(statementLines.id, lineId));
}

/** Money that matches no order: it is held in `unidentified_receipts` until returned. */
async function postUnidentified(tx: Tx, line: StatementLine) {
	const transactionId = await postTransaction(tx, {
		postings: [
			{ direction: 'debit', accountCode: 'cash_clearing', amount: line.amount },
			{ direction: 'credit', accountCode: 'unidentified_receipts', amount: line.amount }
		],
		currency: line.currency,
		idempotencyKey: `statement-line:${line.id}:unidentified`,
		description: 'Unidentified receipt from statement import',
		externalReference: line.reference.slice(0, 255)
	});
	await tx
		.update(statementLines)
		.set({ ledgerTransactionId: transactionId })
		.where(eq(statementLines.id, line.id));
	await raiseAlert(tx, {
		kind: 'unidentified_receipt',
		currency: line.currency,
		amount: line.amount,
		details: { statement_line_id: line.id, reference: line.reference, paid_on: line.paidOn }
	});
}

/** A partial match confirmed (or rejected) by a staff member other than the importer. */
export async function confirmStatementLine(
	executor: Executor,
	input: { lineId: string; actor: Actor; approve: boolean; reason?: string }
) {
	return inTransaction(executor, async (tx) => {
		const line = await lockForUpdate(tx, statementLines, input.lineId);
		if (!line) throw new NotFound('Statement line not found.');
		if (line.status !== 'partial_match')
			throw new Conflict('This line does not need confirmation.');
		const [imported] = await tx
			.select()
			.from(statementImports)
			.where(eq(statementImports.id, line.importId));
		if (imported.importedBy === input.actor.id) {
			throw new PermissionDenied(
				'A partial match must be confirmed by someone other than the importer.',
				'separation_of_duties'
			);
		}
		const now = new Date();
		if (input.approve) {
			if (!line.matchedDeclarationId) throw new Conflict('The line has no matching declaration.');
			const { declaration, order } = await loadDeclaration(tx, line.matchedDeclarationId);
			if (!new Decimal(line.amount).eq(order.totalAmount)) {
				throw new ValidationError(
					'The amount received differs from the order total; reject the line instead.'
				);
			}
			await reviewDeclaration(tx, {
				declarationId: declaration.id,
				reviewer: input.actor,
				approve: true,
				statementLineId: line.id
			});
			await tx
				.update(statementLines)
				.set({ status: 'confirmed', confirmedBy: input.actor.id, confirmedAt: now })
				.where(eq(statementLines.id, line.id));
		} else {
			if (!input.reason?.trim())
				throw new ValidationError('A reason is required.', { reason: 'required' });
			await tx
				.update(statementLines)
				.set({
					status: 'rejected',
					confirmedBy: input.actor.id,
					confirmedAt: now,
					matchNotes: `${line.matchNotes}; rejected: ${input.reason.trim()}`
				})
				.where(eq(statementLines.id, line.id));
			// The money still arrived: it becomes an unidentified receipt to return.
			await postUnidentified(tx, { ...line, status: 'rejected' });
		}
		await recordEvent(tx, {
			action: input.approve
				? 'payment.statement_line_confirmed'
				: 'payment.statement_line_rejected',
			targetType: 'statement_line',
			targetId: line.id,
			actor: input.actor,
			payload: { reason: input.reason ?? '' }
		});
	});
}

export async function statementImportsList(executor: Executor) {
	return executor
		.select()
		.from(statementImports)
		.orderBy(desc(statementImports.createdAt))
		.limit(50);
}

export async function linesNeedingAttention(executor: Executor) {
	return executor
		.select({
			line: statementLines,
			importedBy: statementImports.importedBy,
			method: statementImports.method
		})
		.from(statementLines)
		.innerJoin(statementImports, eq(statementImports.id, statementLines.importId))
		.where(inArray(statementLines.status, ['partial_match', 'unidentified', 'duplicate']))
		.orderBy(desc(statementLines.createdAt))
		.limit(200);
}
