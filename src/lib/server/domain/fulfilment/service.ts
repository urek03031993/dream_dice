/**
 * Prize claim, receipt verification, dispatch and delivery (port of
 * `fulfilment.application.services`, plus the receipt rule for Uruguay):
 * before dispatch, staff record that the winner showed the original payment
 * receipt and that it matches the reconciled reference. Without it, or with an
 * orphan payment, the prize is forfeited.
 */
import { and, desc, eq } from 'drizzle-orm';
import { Conflict, NotFound, PermissionDenied, ValidationError } from '../../common/errors';
import { inTransaction, lockForUpdate, type Executor, type Tx } from '../../db/tx';
import {
	awards,
	complianceDocuments,
	orders,
	paymentDeclarations,
	payments,
	prizeFulfilments,
	prizes,
	raffles,
	tickets,
	type Award,
	type PrizeFulfilment
} from '../../db/schema';
import { LOGISTICS_ROLES, READ_ONLY_ROLES, requireOrgRole } from '../access';
import { recordEvent } from '../audit/service';
import { uploadDocument } from '../compliance/documents';
import { normalizeReference } from '../payments/offline';
import type { Actor } from '../types';

type Upload = { bytes: Uint8Array; filename: string; contentType: string };

async function loadAward(tx: Tx, awardId: string) {
	const award = await lockForUpdate(tx, awards, awardId);
	if (!award) throw new NotFound('Award not found.');
	const [raffle] = await tx.select().from(raffles).where(eq(raffles.id, award.raffleId));
	const [ticket] = await tx.select().from(tickets).where(eq(tickets.id, award.ticketId));
	return { award, raffle, ticket };
}

function event(
	tx: Executor,
	action: string,
	award: Award,
	raffle: { id: string; operatorId: string },
	actor: Actor,
	payload?: Record<string, unknown>
) {
	return recordEvent(tx, {
		action,
		targetType: 'award',
		targetId: award.id,
		actor,
		raffleId: raffle.id,
		organizationId: raffle.operatorId,
		payload
	});
}

async function lockFulfilment(tx: Tx, awardId: string): Promise<PrizeFulfilment> {
	const [fulfilment] = await tx
		.select()
		.from(prizeFulfilments)
		.where(eq(prizeFulfilments.awardId, awardId))
		.for('update');
	if (!fulfilment) throw new Conflict('The prize has not been claimed yet.');
	return fulfilment;
}

export async function claimPrize(
	executor: Executor,
	input: {
		claimant: Actor;
		awardId: string;
		deliveryCountry: string;
		recipientName: string;
		deliveryAddress: string;
		contactPhone: string;
		identityDocument: Upload;
	}
): Promise<PrizeFulfilment> {
	for (const [field, value] of [
		['recipient_name', input.recipientName],
		['delivery_address', input.deliveryAddress],
		['contact_phone', input.contactPhone]
	] as const) {
		if (!value?.trim())
			throw new ValidationError('Complete every delivery field.', { [field]: 'required' });
	}
	return inTransaction(executor, async (tx) => {
		const { award, raffle, ticket } = await loadAward(tx, input.awardId);
		if (ticket.ownerId !== input.claimant.id)
			throw new PermissionDenied('Only the winner can claim this prize.');
		if (award.status !== 'announced') throw new Conflict('The prize is not available to claim.');
		const now = new Date();
		if (now > award.claimDeadlineAt) throw new Conflict('The claim period has expired.');
		const country = input.deliveryCountry.toUpperCase();
		if (!raffle.allowedDeliveryCountries.includes(country)) {
			throw new ValidationError('Country not allowed for this raffle.', {
				delivery_country: 'not_allowed'
			});
		}
		const identity = await uploadDocument(tx, {
			...input.identityDocument,
			documentType: 'identity_document',
			bucket: 'kyc-documents',
			actor: input.claimant,
			ownerUserId: input.claimant.id,
			allowed: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
			metadata: { award_id: award.id }
		});
		const [fulfilment] = await tx
			.insert(prizeFulfilments)
			.values({
				awardId: award.id,
				claimantId: input.claimant.id,
				deliveryCountry: country,
				recipientName: input.recipientName.trim(),
				deliveryAddress: input.deliveryAddress.trim(),
				contactPhone: input.contactPhone.trim(),
				identityDocumentId: identity.id,
				claimedAt: now
			})
			.returning();
		await tx.update(awards).set({ status: 'claimed' }).where(eq(awards.id, award.id));
		await event(tx, 'prize.claimed', award, raffle, input.claimant);
		return fulfilment;
	});
}

/**
 * Staff check the original receipt the winner shows. For an offline payment the
 * reference on the receipt must equal the reconciled declaration; for an online
 * payment, the provider's payment id or the order reference.
 */
export async function verifyPrizeReceipt(
	executor: Executor,
	input: { actor: Actor; awardId: string; receiptReference: string }
): Promise<PrizeFulfilment> {
	return inTransaction(executor, async (tx) => {
		const { award, raffle, ticket } = await loadAward(tx, input.awardId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, LOGISTICS_ROLES);
		const fulfilment = await lockFulfilment(tx, award.id);
		if (fulfilment.receiptVerifiedAt) throw new Conflict('The receipt was already verified.');
		if (fulfilment.claimantId === input.actor.id) {
			throw new PermissionDenied('You cannot verify your own receipt.', 'separation_of_duties');
		}
		const [order] = await tx.select().from(orders).where(eq(orders.id, ticket.orderId!));
		const [payment] = await tx
			.select()
			.from(payments)
			.where(and(eq(payments.orderId, order.id), eq(payments.status, 'approved')));
		if (!payment)
			throw new Conflict(
				'The winning ticket has no approved payment (orphan payment): forfeit the prize.'
			);

		const given = normalizeReference(input.receiptReference);
		let expected: string[];
		if (payment.provider === 'manual') {
			const [declaration] = await tx
				.select()
				.from(paymentDeclarations)
				.where(
					and(
						eq(paymentDeclarations.paymentId, payment.id),
						eq(paymentDeclarations.status, 'approved')
					)
				);
			if (!declaration)
				throw new Conflict(
					'No reconciled declaration for this payment (orphan payment): forfeit the prize.'
				);
			expected = [declaration.normalizedReference];
		} else {
			expected = [
				normalizeReference(payment.providerPaymentId),
				normalizeReference(order.publicReference)
			].filter(Boolean);
		}
		if (!expected.includes(given)) {
			throw new ValidationError('The receipt does not match the reconciled payment.', {
				receipt_reference: 'mismatch'
			});
		}
		const [updated] = await tx
			.update(prizeFulfilments)
			.set({ receiptVerifiedAt: new Date(), receiptVerifiedBy: input.actor.id })
			.where(eq(prizeFulfilments.id, fulfilment.id))
			.returning();
		await event(tx, 'prize.receipt_verified', award, raffle, input.actor, {
			payment_id: payment.id
		});
		return updated;
	});
}

/** No receipt, an orphan payment or an expired claim: the prize is lost. */
export async function forfeitAward(
	executor: Executor,
	input: { actor: Actor; awardId: string; reason: string }
) {
	if (!input.reason?.trim())
		throw new ValidationError('A reason is required.', { reason: 'required' });
	return inTransaction(executor, async (tx) => {
		const { award, raffle } = await loadAward(tx, input.awardId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, ['owner', 'compliance']);
		if (!['announced', 'claimed'].includes(award.status))
			throw new Conflict('This award cannot be forfeited.');
		const [fulfilment] = await tx
			.select()
			.from(prizeFulfilments)
			.where(eq(prizeFulfilments.awardId, award.id));
		if (fulfilment && fulfilment.status !== 'claimed')
			throw new Conflict('The prize was already dispatched.');
		const [updated] = await tx
			.update(awards)
			.set({ status: 'forfeited' })
			.where(eq(awards.id, award.id))
			.returning();
		await event(tx, 'award.forfeited', award, raffle, input.actor, { reason: input.reason.trim() });
		return updated;
	});
}

export async function dispatchPrize(
	executor: Executor,
	input: {
		actor: Actor;
		awardId: string;
		carrierName: string;
		trackingNumber: string;
		customsDocument?: Upload | null;
	}
): Promise<PrizeFulfilment> {
	if (!input.carrierName?.trim() || !input.trackingNumber?.trim()) {
		throw new ValidationError('Carrier and tracking number are required.');
	}
	return inTransaction(executor, async (tx) => {
		const { award, raffle } = await loadAward(tx, input.awardId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, LOGISTICS_ROLES);
		const fulfilment = await lockFulfilment(tx, award.id);
		if (fulfilment.status !== 'claimed')
			throw new Conflict('The prize has already been dispatched.');
		if (!fulfilment.receiptVerifiedAt) {
			throw new Conflict('Verify the original payment receipt before dispatching.');
		}
		let customsDocumentId: string | null = null;
		if (input.customsDocument) {
			const doc = await uploadDocument(tx, {
				...input.customsDocument,
				documentType: 'customs_document',
				bucket: 'compliance-documents',
				actor: input.actor,
				ownerOrganizationId: raffle.operatorId,
				metadata: { award_id: award.id }
			});
			customsDocumentId = doc.id;
		} else if (fulfilment.deliveryCountry !== 'UY') {
			throw new ValidationError('Required for international shipments.', {
				customs_document: 'required'
			});
		}
		const [updated] = await tx
			.update(prizeFulfilments)
			.set({
				status: 'dispatched',
				carrierName: input.carrierName.trim(),
				trackingNumber: input.trackingNumber.trim(),
				customsDocumentId,
				dispatchedAt: new Date(),
				dispatchedBy: input.actor.id
			})
			.where(eq(prizeFulfilments.id, fulfilment.id))
			.returning();
		await tx
			.update(raffles)
			.set({ status: 'fulfilment_in_progress' })
			.where(eq(raffles.id, raffle.id));
		await event(tx, 'prize.dispatched', award, raffle, input.actor, {
			tracking_number: input.trackingNumber.trim()
		});
		return updated;
	});
}

export async function confirmPrizeDelivery(
	executor: Executor,
	input: { actor: Actor; awardId: string; proofOfDelivery: Upload }
): Promise<PrizeFulfilment> {
	return inTransaction(executor, async (tx) => {
		const { award, raffle } = await loadAward(tx, input.awardId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, LOGISTICS_ROLES);
		const fulfilment = await lockFulfilment(tx, award.id);
		if (fulfilment.status !== 'dispatched')
			throw new Conflict('The prize has not been dispatched.');
		const proof = await uploadDocument(tx, {
			...input.proofOfDelivery,
			documentType: 'delivery_receipt',
			bucket: 'compliance-documents',
			actor: input.actor,
			ownerOrganizationId: raffle.operatorId,
			metadata: { award_id: award.id }
		});
		const [updated] = await tx
			.update(prizeFulfilments)
			.set({
				status: 'delivered',
				proofOfDeliveryDocumentId: proof.id,
				deliveredAt: new Date(),
				deliveredBy: input.actor.id
			})
			.where(eq(prizeFulfilments.id, fulfilment.id))
			.returning();
		await tx.update(prizes).set({ status: 'delivered' }).where(eq(prizes.id, award.prizeId));
		await tx.update(raffles).set({ status: 'closed' }).where(eq(raffles.id, raffle.id));
		await event(tx, 'prize.delivered', award, raffle, input.actor);
		return updated;
	});
}

// --- Queries ---------------------------------------------------------------------

/** Claims for a raffle (panel). Delivery details are decrypted on read. */
export async function fulfilmentsForRaffle(executor: Executor, actor: Actor, raffleId: string) {
	const [raffle] = await executor.select().from(raffles).where(eq(raffles.id, raffleId));
	if (!raffle) throw new NotFound('Raffle not found.');
	await requireOrgRole(executor, actor, raffle.operatorId, READ_ONLY_ROLES);
	return executor
		.select({
			award: awards,
			fulfilment: prizeFulfilments,
			ticketNumber: tickets.number,
			prizeTitle: prizes.title
		})
		.from(awards)
		.innerJoin(tickets, eq(tickets.id, awards.ticketId))
		.innerJoin(prizes, eq(prizes.id, awards.prizeId))
		.leftJoin(prizeFulfilments, eq(prizeFulfilments.awardId, awards.id))
		.where(eq(awards.raffleId, raffleId))
		.orderBy(desc(awards.calculatedAt));
}

export async function fulfilmentForClaimant(
	executor: Executor,
	claimantId: string,
	awardId: string
) {
	const [row] = await executor
		.select()
		.from(prizeFulfilments)
		.where(and(eq(prizeFulfilments.awardId, awardId), eq(prizeFulfilments.claimantId, claimantId)));
	return row ?? null;
}

export async function documentById(executor: Executor, id: string) {
	const [doc] = await executor
		.select()
		.from(complianceDocuments)
		.where(eq(complianceDocuments.id, id));
	return doc ?? null;
}
