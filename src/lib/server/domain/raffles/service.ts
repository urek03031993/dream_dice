/**
 * Raffles, prizes, draw rules and the sales lifecycle (port of
 * `raffles.application.services`). Every transition locks the raffle, checks
 * its state and the actor's role on the operator, mutates and records an event.
 */
import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { and, asc, desc, eq, inArray, lte, max, notInArray, sql } from 'drizzle-orm';
import { Conflict, NotFound, ValidationError } from '../../common/errors';
import { canonicalHash } from '../../common/hashing';
import { inTransaction, lockForUpdate, type Executor, type Tx } from '../../db/tx';
import {
	complianceDocuments,
	drawRuleVersions,
	eligibilityManifests,
	organizations,
	prizes,
	raffles,
	tickets,
	type DocumentType,
	type DrawRuleVersion,
	type Prize,
	type Raffle,
	type RaffleStatus
} from '../../db/schema';
import { COMPLIANCE_REVIEWERS, RAFFLE_MANAGERS, READ_ONLY_ROLES, requireOrgRole } from '../access';
import { recordEvent } from '../audit/service';
import { isExpired, uploadDocument } from '../compliance/documents';
import { writeManifest } from '../official-results/manifests';
import { expirePendingOrders } from '../ticketing/expiry';
import type { Actor } from '../types';

export const PUBLIC_STATUSES: RaffleStatus[] = [
	'published',
	'sales_open',
	'sales_closed',
	'awaiting_official_result',
	'result_validated',
	'awarded',
	'fulfilment_in_progress',
	'closed'
];
export const EDITABLE_STATUSES: RaffleStatus[] = ['draft', 'under_review', 'approved'];

export function mayAcceptSales(raffle: Raffle, now = new Date()): boolean {
	return (
		raffle.status === 'sales_open' &&
		!!raffle.salesOpenAt &&
		!!raffle.salesCloseAt &&
		raffle.salesOpenAt <= now &&
		now < raffle.salesCloseAt
	);
}

export function theoreticalIssueAmount(raffle: Raffle): Decimal {
	return new Decimal(raffle.ticketPrice).times(raffle.totalTicketCapacity);
}

function event(
	executor: Executor,
	action: string,
	raffle: Pick<Raffle, 'id' | 'operatorId'>,
	actor: Actor | null,
	payload?: Record<string, unknown>
) {
	return recordEvent(executor, {
		action,
		targetType: 'raffle',
		targetId: raffle.id,
		actor,
		raffleId: raffle.id,
		organizationId: raffle.operatorId,
		payload
	});
}

export async function getRaffle(executor: Executor, raffleId: string): Promise<Raffle> {
	const [raffle] = await executor.select().from(raffles).where(eq(raffles.id, raffleId));
	if (!raffle) throw new NotFound('Raffle not found.');
	return raffle;
}

async function lockRaffle(tx: Tx, raffleId: string): Promise<Raffle> {
	const raffle = await lockForUpdate(tx, raffles, raffleId);
	if (!raffle) throw new NotFound('Raffle not found.');
	return raffle;
}

// --- Drafts ---------------------------------------------------------------------

export interface RaffleDraftInput {
	publicSlug: string;
	publicName: string;
	publicDescription: string;
	currency: string;
	ticketPrice: Decimal.Value;
	totalTicketCapacity: number;
	ticketDigits: number;
	salesOpenAt?: Date | null;
	salesCloseAt?: Date | null;
	officialDrawAt: Date;
	allowedDeliveryCountries: string[];
	regulatoryReference?: string;
}

function validateDraft(input: RaffleDraftInput) {
	if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.publicSlug)) {
		throw new ValidationError('The slug uses lowercase letters, numbers and dashes.', {
			public_slug: 'invalid'
		});
	}
	const price = new Decimal(input.ticketPrice);
	if (price.lte(0) || price.decimalPlaces() > 2) {
		throw new ValidationError('The ticket price must be positive.', { ticket_price: 'invalid' });
	}
	if (!Number.isInteger(input.ticketDigits) || input.ticketDigits < 1 || input.ticketDigits > 18) {
		throw new ValidationError('Ticket digits must be between 1 and 18.', {
			ticket_digits: 'invalid'
		});
	}
	if (!Number.isInteger(input.totalTicketCapacity) || input.totalTicketCapacity < 1) {
		throw new ValidationError('Capacity must be positive.', { total_ticket_capacity: 'invalid' });
	}
	if (10 ** input.ticketDigits < input.totalTicketCapacity) {
		throw new ValidationError('Not enough digits for the ticket capacity.', {
			ticket_digits: 'too_few'
		});
	}
	if (input.salesOpenAt && input.salesCloseAt && input.salesCloseAt <= input.salesOpenAt) {
		throw new ValidationError('Sales must close after they open.', { sales_close_at: 'invalid' });
	}
	if (input.salesCloseAt && input.salesCloseAt > input.officialDrawAt) {
		throw new ValidationError('Sales must close before the official draw.', {
			sales_close_at: 'after_draw'
		});
	}
}

export async function createRaffleDraft(
	executor: Executor,
	input: RaffleDraftInput & { actor: Actor; operatorId: string; beneficiaryId: string }
): Promise<Raffle> {
	validateDraft(input);
	return inTransaction(executor, async (tx) => {
		const [operator] = await tx
			.select()
			.from(organizations)
			.where(
				and(eq(organizations.id, input.operatorId), eq(organizations.organizationType, 'operator'))
			);
		if (!operator)
			throw new ValidationError('Operator not found.', { organization_id: 'not_found' });
		await requireOrgRole(
			tx,
			input.actor,
			operator.id,
			['owner', 'campaign_operator'],
			'You cannot create raffles for this organization.'
		);
		const [beneficiary] = await tx
			.select()
			.from(organizations)
			.where(
				and(
					eq(organizations.id, input.beneficiaryId),
					eq(organizations.organizationType, 'beneficiary')
				)
			);
		if (!beneficiary) {
			throw new ValidationError('Beneficiary not found.', { beneficiary_id: 'not_found' });
		}
		const [slugTaken] = await tx
			.select({ id: raffles.id })
			.from(raffles)
			.where(eq(raffles.publicSlug, input.publicSlug));
		if (slugTaken) throw new Conflict('A raffle with that slug already exists.');

		const [raffle] = await tx
			.insert(raffles)
			.values({
				operatorId: operator.id,
				beneficiaryId: beneficiary.id,
				publicSlug: input.publicSlug,
				publicName: input.publicName,
				publicDescription: input.publicDescription,
				internalReference: `RF-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`,
				currency: input.currency.toUpperCase(),
				ticketPrice: new Decimal(input.ticketPrice).toFixed(2),
				totalTicketCapacity: input.totalTicketCapacity,
				ticketDigits: input.ticketDigits,
				salesOpenAt: input.salesOpenAt ?? null,
				salesCloseAt: input.salesCloseAt ?? null,
				officialDrawAt: input.officialDrawAt,
				allowedDeliveryCountries: input.allowedDeliveryCountries.map((c) => c.toUpperCase()),
				regulatoryReference: input.regulatoryReference ?? '',
				createdBy: input.actor.id,
				updatedBy: input.actor.id
			})
			.returning();
		await event(tx, 'raffle.created', raffle, input.actor);
		return raffle;
	});
}

export async function updateRaffleDraft(
	executor: Executor,
	input: Partial<RaffleDraftInput> & { actor: Actor; raffleId: string }
): Promise<Raffle> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RAFFLE_MANAGERS);
		if (!EDITABLE_STATUSES.includes(raffle.status)) {
			throw new Conflict('Only a draft raffle can be edited.');
		}
		const merged: RaffleDraftInput = {
			publicSlug: input.publicSlug ?? raffle.publicSlug,
			publicName: input.publicName ?? raffle.publicName,
			publicDescription: input.publicDescription ?? raffle.publicDescription,
			currency: input.currency ?? raffle.currency,
			ticketPrice: input.ticketPrice ?? raffle.ticketPrice,
			totalTicketCapacity: input.totalTicketCapacity ?? raffle.totalTicketCapacity,
			ticketDigits: input.ticketDigits ?? raffle.ticketDigits,
			salesOpenAt: input.salesOpenAt === undefined ? raffle.salesOpenAt : input.salesOpenAt,
			salesCloseAt: input.salesCloseAt === undefined ? raffle.salesCloseAt : input.salesCloseAt,
			officialDrawAt: input.officialDrawAt ?? raffle.officialDrawAt,
			allowedDeliveryCountries: input.allowedDeliveryCountries ?? raffle.allowedDeliveryCountries,
			regulatoryReference: input.regulatoryReference ?? raffle.regulatoryReference
		};
		validateDraft(merged);
		const [updated] = await tx
			.update(raffles)
			.set({
				...merged,
				currency: merged.currency.toUpperCase(),
				ticketPrice: new Decimal(merged.ticketPrice).toFixed(2),
				updatedBy: input.actor.id
			})
			.where(eq(raffles.id, raffle.id))
			.returning();
		await event(tx, 'raffle.updated', raffle, input.actor);
		return updated;
	});
}

// --- Prizes, rules and documents ----------------------------------------------------

export interface PrizeInput {
	position?: number;
	title: string;
	description: string;
	brand?: string;
	model?: string;
	serialNumber?: string;
	marketValueAmount: Decimal.Value;
	marketValueCurrency?: string;
	valuationDate: string;
	ownerOrganizationId: string;
	deliveryResponsibleId: string;
	deliveryCountries: string[];
	deliveryLocationDescription: string;
	deliveryDeadlineDays: number;
	imageUrl?: string;
	ownershipDocumentId?: string | null;
	valuationDocumentId?: string | null;
	deliveryCommitmentDocumentId?: string | null;
}

export async function addPrize(
	executor: Executor,
	input: PrizeInput & { actor: Actor; raffleId: string }
): Promise<Prize> {
	const value = new Decimal(input.marketValueAmount);
	if (value.lte(0)) throw new ValidationError('The market value must be positive.');
	if (!Number.isInteger(input.deliveryDeadlineDays) || input.deliveryDeadlineDays < 1) {
		throw new ValidationError('The delivery deadline must be at least one day.');
	}
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RAFFLE_MANAGERS);
		if (!EDITABLE_STATUSES.includes(raffle.status)) {
			throw new Conflict('Prizes can only be added to a draft raffle.');
		}
		let position = input.position;
		if (!position) {
			const [row] = await tx
				.select({ max: max(prizes.position) })
				.from(prizes)
				.where(eq(prizes.raffleId, raffle.id));
			position = (row?.max ?? 0) + 1;
		}
		const [taken] = await tx
			.select({ id: prizes.id })
			.from(prizes)
			.where(and(eq(prizes.raffleId, raffle.id), eq(prizes.position, position)));
		if (taken) throw new Conflict(`Position ${position} already has a prize.`);
		const [prize] = await tx
			.insert(prizes)
			.values({
				raffleId: raffle.id,
				position,
				title: input.title,
				description: input.description,
				brand: input.brand ?? '',
				model: input.model ?? '',
				serialNumber: input.serialNumber ?? '',
				marketValueAmount: value.toFixed(2),
				marketValueCurrency: (input.marketValueCurrency ?? raffle.currency).toUpperCase(),
				valuationDate: input.valuationDate,
				ownerOrganizationId: input.ownerOrganizationId,
				deliveryResponsibleId: input.deliveryResponsibleId,
				deliveryCountries: input.deliveryCountries.map((c) => c.toUpperCase()),
				deliveryLocationDescription: input.deliveryLocationDescription,
				deliveryDeadlineDays: input.deliveryDeadlineDays,
				imageUrl: input.imageUrl ?? '',
				ownershipDocumentId: input.ownershipDocumentId ?? null,
				valuationDocumentId: input.valuationDocumentId ?? null,
				deliveryCommitmentDocumentId: input.deliveryCommitmentDocumentId ?? null,
				createdBy: input.actor.id,
				updatedBy: input.actor.id
			})
			.returning();
		await recordEvent(tx, {
			action: 'prize.created',
			targetType: 'prize',
			targetId: prize.id,
			actor: input.actor,
			raffleId: raffle.id,
			organizationId: raffle.operatorId,
			payload: { title: prize.title, position }
		});
		return prize;
	});
}

export async function removePrize(executor: Executor, input: { actor: Actor; prizeId: string }) {
	return inTransaction(executor, async (tx) => {
		const prize = await lockForUpdate(tx, prizes, input.prizeId);
		if (!prize) throw new NotFound('Prize not found.');
		const raffle = await lockRaffle(tx, prize.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RAFFLE_MANAGERS);
		if (!EDITABLE_STATUSES.includes(raffle.status)) {
			throw new Conflict('Prizes can only be removed from a draft raffle.');
		}
		await tx.delete(prizes).where(eq(prizes.id, prize.id));
		await recordEvent(tx, {
			action: 'prize.removed',
			targetType: 'prize',
			targetId: prize.id,
			actor: input.actor,
			raffleId: raffle.id,
			organizationId: raffle.operatorId
		});
	});
}

export interface DrawRuleInput {
	officialSourceType: 'dnlq_lottery' | 'dnlq_quiniela' | 'other_authorized';
	officialSourceName: string;
	officialSourceUrl: string;
	drawIdentifier: string;
	scheduledDrawAt: Date;
	sourceField: string;
	matchingMethod: 'exact' | 'last_n_digits';
	ruleDefinition?: Record<string, unknown>;
	unsoldWinningNumberPolicy: string;
}

export function ruleHash(raffleId: string, version: number, input: DrawRuleInput): string {
	return canonicalHash({
		raffle_id: raffleId,
		version,
		official_source_type: input.officialSourceType,
		official_source_name: input.officialSourceName,
		official_source_url: input.officialSourceUrl,
		draw_identifier: input.drawIdentifier,
		scheduled_draw_at: input.scheduledDrawAt,
		source_field: input.sourceField,
		matching_method: input.matchingMethod,
		rule_definition: input.ruleDefinition ?? {},
		unsold_winning_number_policy: input.unsoldWinningNumberPolicy
	});
}

/** Rules are versioned: a correction before publication is a new version. */
export async function addDrawRule(
	executor: Executor,
	input: DrawRuleInput & { actor: Actor; raffleId: string }
): Promise<DrawRuleVersion> {
	if (!/^https:\/\//.test(input.officialSourceUrl)) {
		throw new ValidationError('The official source must be an https URL.', {
			official_source_url: 'invalid'
		});
	}
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RAFFLE_MANAGERS);
		if (!EDITABLE_STATUSES.includes(raffle.status)) {
			throw new Conflict('Draw rules can only be added before publication.');
		}
		if (input.scheduledDrawAt.getTime() !== raffle.officialDrawAt.getTime()) {
			throw new ValidationError("The rule's date must match the raffle's official draw date.", {
				scheduled_draw_at: 'mismatch'
			});
		}
		const [row] = await tx
			.select({ max: max(drawRuleVersions.version) })
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.raffleId, raffle.id));
		const version = (row?.max ?? 0) + 1;
		const definition = input.ruleDefinition ?? { digits: raffle.ticketDigits };
		const [rule] = await tx
			.insert(drawRuleVersions)
			.values({
				raffleId: raffle.id,
				version,
				officialSourceType: input.officialSourceType,
				officialSourceName: input.officialSourceName,
				officialSourceUrl: input.officialSourceUrl,
				drawIdentifier: input.drawIdentifier,
				scheduledDrawAt: input.scheduledDrawAt,
				sourceField: input.sourceField,
				matchingMethod: input.matchingMethod,
				ruleDefinition: definition,
				unsoldWinningNumberPolicy: input.unsoldWinningNumberPolicy,
				ruleSha256: ruleHash(raffle.id, version, { ...input, ruleDefinition: definition }),
				createdBy: input.actor.id,
				updatedBy: input.actor.id
			})
			.returning();
		await recordEvent(tx, {
			action: 'draw_rule.created',
			targetType: 'draw_rule',
			targetId: rule.id,
			actor: input.actor,
			raffleId: raffle.id,
			organizationId: raffle.operatorId,
			payload: { version, rule_sha256: rule.ruleSha256 }
		});
		return rule;
	});
}

export async function uploadRaffleDocument(
	executor: Executor,
	input: {
		actor: Actor;
		raffleId: string;
		documentType: DocumentType;
		bytes: Uint8Array;
		filename: string;
		contentType: string;
		expiresAt?: Date | null;
	}
) {
	return inTransaction(executor, async (tx) => {
		const raffle = await getRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RAFFLE_MANAGERS);
		const document = await uploadDocument(tx, {
			bytes: input.bytes,
			filename: input.filename,
			contentType: input.contentType,
			documentType: input.documentType,
			bucket: 'compliance-documents',
			actor: input.actor,
			ownerOrganizationId: raffle.operatorId,
			expiresAt: input.expiresAt ?? null,
			metadata: { raffle_id: raffle.id }
		});
		await recordEvent(tx, {
			action: 'compliance.document_uploaded',
			targetType: 'compliance_document',
			targetId: document.id,
			actor: input.actor,
			raffleId: raffle.id,
			organizationId: raffle.operatorId,
			payload: { document_type: document.documentType, sha256: document.sha256 }
		});
		return document;
	});
}

export async function raffleDocuments(executor: Executor, raffle: Raffle) {
	return executor
		.select()
		.from(complianceDocuments)
		.where(
			and(
				eq(complianceDocuments.ownerOrganizationId, raffle.operatorId),
				sql`${complianceDocuments.metadata} ->> 'raffle_id' = ${raffle.id}`
			)
		)
		.orderBy(desc(complianceDocuments.createdAt));
}

// --- Lifecycle -------------------------------------------------------------------

async function getDocument(tx: Executor, documentId: string, type: DocumentType, field: string) {
	const [doc] = await tx
		.select()
		.from(complianceDocuments)
		.where(eq(complianceDocuments.id, documentId));
	if (!doc || doc.documentType !== type) {
		throw new ValidationError('Document not found or of the wrong type.', { [field]: 'invalid' });
	}
	if (isExpired(doc))
		throw new ValidationError('The document has expired.', { [field]: 'expired' });
	return doc;
}

export async function publishRaffle(
	executor: Executor,
	input: {
		actor: Actor;
		raffleId: string;
		legalTermsDocumentId: string;
		regulatoryDocumentId: string;
		drawRuleId: string;
		prizeIds: string[];
	}
): Promise<Raffle> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(
			tx,
			input.actor,
			raffle.operatorId,
			COMPLIANCE_REVIEWERS,
			'Only compliance can approve this operation.'
		);
		if (raffle.status !== 'draft' && raffle.status !== 'approved') {
			throw new Conflict('The raffle is no longer a draft.');
		}
		const terms = await getDocument(
			tx,
			input.legalTermsDocumentId,
			'terms_and_conditions',
			'legal_terms_document_id'
		);
		const regulatory = await getDocument(
			tx,
			input.regulatoryDocumentId,
			'authorization',
			'regulatory_document_id'
		);

		const [rule] = await tx
			.select()
			.from(drawRuleVersions)
			.where(
				and(eq(drawRuleVersions.id, input.drawRuleId), eq(drawRuleVersions.raffleId, raffle.id))
			);
		if (!rule)
			throw new ValidationError('Draw rule not found for this raffle.', {
				draw_rule_id: 'not_found'
			});
		if (rule.scheduledDrawAt.getTime() !== raffle.officialDrawAt.getTime()) {
			throw new ValidationError("The rule's date does not match the official draw date.", {
				draw_rule_id: 'date_mismatch'
			});
		}
		if (!raffle.salesCloseAt) {
			throw new ValidationError('Set the sales closing date before publishing.', {
				sales_close_at: 'required'
			});
		}

		const uniqueIds = [...new Set(input.prizeIds)];
		const found = uniqueIds.length
			? await tx
					.select()
					.from(prizes)
					.where(and(inArray(prizes.id, uniqueIds), eq(prizes.raffleId, raffle.id)))
			: [];
		if (found.length === 0 || found.length !== uniqueIds.length) {
			throw new ValidationError('Prizes not found for this raffle.', { prize_ids: 'not_found' });
		}

		await tx
			.update(drawRuleVersions)
			.set({ isActive: false })
			.where(and(eq(drawRuleVersions.raffleId, raffle.id), eq(drawRuleVersions.isActive, true)));
		await tx
			.update(drawRuleVersions)
			.set({ isActive: true })
			.where(eq(drawRuleVersions.id, rule.id));
		await tx.update(prizes).set({ status: 'verified' }).where(inArray(prizes.id, uniqueIds));

		const configHash = canonicalHash({
			raffle: raffle.id,
			ticket_price: new Decimal(raffle.ticketPrice).toFixed(2),
			capacity: raffle.totalTicketCapacity,
			ticket_digits: raffle.ticketDigits,
			official_draw_at: raffle.officialDrawAt,
			draw_rule_sha256: rule.ruleSha256,
			terms_sha256: terms.sha256,
			prizes: [...uniqueIds].sort()
		});
		const [updated] = await tx
			.update(raffles)
			.set({
				legalTermsDocumentId: terms.id,
				legalTermsSha256: terms.sha256,
				regulatoryDocumentId: regulatory.id,
				regulatoryReference: raffle.regulatoryReference || regulatory.filename,
				immutableConfigHash: configHash,
				status: 'published',
				publishedAt: new Date(),
				updatedBy: input.actor.id
			})
			.where(eq(raffles.id, raffle.id))
			.returning();
		await event(tx, 'raffle.published', raffle, input.actor, { immutable_config_hash: configHash });
		return updated;
	});
}

export async function openRaffleSales(
	executor: Executor,
	input: { actor: Actor; raffleId: string }
): Promise<Raffle> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(
			tx,
			input.actor,
			raffle.operatorId,
			COMPLIANCE_REVIEWERS,
			'You do not have permission on this raffle.'
		);
		if (raffle.status !== 'published')
			throw new Conflict('Only a published raffle can open sales.');
		const now = new Date();
		if (raffle.salesCloseAt && raffle.salesCloseAt <= now) {
			throw new ValidationError('The sales window has already ended.');
		}
		const [updated] = await tx
			.update(raffles)
			.set({
				status: 'sales_open',
				// Opening now, so the effective sales window starts at this moment.
				salesOpenAt: !raffle.salesOpenAt || raffle.salesOpenAt > now ? now : raffle.salesOpenAt,
				updatedBy: input.actor.id
			})
			.where(eq(raffles.id, raffle.id))
			.returning();
		await event(tx, 'raffle.sales_opened', raffle, input.actor);
		return updated;
	});
}

export interface ClosingResult {
	raffleStatus: RaffleStatus;
	eligibleTicketCount: number;
	manifestSha256: string;
	manifestStorageKey: string;
	expiredOrders: number;
}

/**
 * Closes sales: unpaid (and unreconciled offline) orders expire, ISSUED tickets
 * become ELIGIBLE, and the SHA-256 eligibility manifest is written once.
 */
export async function closeRaffleSales(
	executor: Executor,
	input: { actor: Actor | null; raffleId: string; closingReason?: string; system?: boolean }
): Promise<ClosingResult> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		if (!input.system) {
			await requireOrgRole(
				tx,
				input.actor,
				raffle.operatorId,
				RAFFLE_MANAGERS,
				'You do not have permission on this raffle.'
			);
		}
		if (raffle.status !== 'sales_open') throw new Conflict('Sales are not open.');

		const now = new Date();
		const expiredOrders = await expirePendingOrders(tx, { raffleId: raffle.id, now, all: true });
		await tx
			.update(tickets)
			.set({ status: 'eligible', eligibilityConfirmedAt: now })
			.where(and(eq(tickets.raffleId, raffle.id), eq(tickets.status, 'issued')));
		const rows = await tx
			.select({ number: tickets.normalizedNumber })
			.from(tickets)
			.where(and(eq(tickets.raffleId, raffle.id), eq(tickets.status, 'eligible')))
			.orderBy(asc(tickets.normalizedNumber));
		const numbers = rows.map((row) => row.number);
		const { storageKey, sha256 } = await writeManifest(raffle.id, numbers);

		await tx.insert(eligibilityManifests).values({
			raffleId: raffle.id,
			ticketCount: numbers.length,
			storageKey,
			sha256,
			generatedAt: now,
			generatorVersion: 'manifest-v1'
		});
		await tx
			.update(raffles)
			.set({
				status: 'awaiting_official_result',
				salesClosedAt: now,
				updatedBy: input.actor?.id ?? null
			})
			.where(eq(raffles.id, raffle.id));
		await event(tx, 'raffle.sales_closed', raffle, input.actor, {
			reason: input.closingReason ?? '',
			manifest_sha256: sha256,
			expired_orders: expiredOrders
		});
		return {
			raffleStatus: 'awaiting_official_result',
			eligibleTicketCount: numbers.length,
			manifestSha256: sha256,
			manifestStorageKey: storageKey,
			expiredOrders
		};
	});
}

/** Cancels a raffle that never sold a ticket. */
export async function cancelRaffle(
	executor: Executor,
	input: { actor: Actor; raffleId: string; reason: string }
): Promise<Raffle> {
	if (!input.reason?.trim())
		throw new ValidationError('A reason is required.', { reason: 'required' });
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, COMPLIANCE_REVIEWERS);
		if (!['draft', 'under_review', 'approved', 'published'].includes(raffle.status)) {
			throw new Conflict('Only a raffle without sales can be cancelled.');
		}
		const [sold] = await tx
			.select({ id: tickets.id })
			.from(tickets)
			.where(eq(tickets.raffleId, raffle.id))
			.limit(1);
		if (sold) throw new Conflict('The raffle already has tickets.');
		const [updated] = await tx
			.update(raffles)
			.set({ status: 'cancelled', updatedBy: input.actor.id })
			.where(eq(raffles.id, raffle.id))
			.returning();
		await event(tx, 'raffle.cancelled', raffle, input.actor, { reason: input.reason });
		return updated;
	});
}

/** Raffles whose sales window ended but are still open (closed by the cron). */
export async function rafflesDueForClosing(executor: Executor, now = new Date()) {
	return executor
		.select({ id: raffles.id })
		.from(raffles)
		.where(and(eq(raffles.status, 'sales_open'), lte(raffles.salesCloseAt, now)));
}

// --- Queries ---------------------------------------------------------------------

export async function listPublicRaffles(executor: Executor) {
	const rows = await executor
		.select()
		.from(raffles)
		.where(inArray(raffles.status, PUBLIC_STATUSES))
		.orderBy(desc(raffles.publishedAt));
	const prizeRows = rows.length
		? await executor
				.select()
				.from(prizes)
				.where(
					inArray(
						prizes.raffleId,
						rows.map((r) => r.id)
					)
				)
				.orderBy(asc(prizes.position))
		: [];
	return rows.map((raffle) => ({
		raffle,
		prizes: prizeRows.filter((prize) => prize.raffleId === raffle.id)
	}));
}

export async function getPublicRaffle(executor: Executor, slug: string) {
	const [raffle] = await executor
		.select()
		.from(raffles)
		.where(and(eq(raffles.publicSlug, slug), inArray(raffles.status, PUBLIC_STATUSES)));
	if (!raffle) throw new NotFound('Raffle not found.');
	const raffleprizes = await executor
		.select()
		.from(prizes)
		.where(eq(prizes.raffleId, raffle.id))
		.orderBy(asc(prizes.position));
	const [rule] = await executor
		.select()
		.from(drawRuleVersions)
		.where(and(eq(drawRuleVersions.raffleId, raffle.id), eq(drawRuleVersions.isActive, true)));
	const [beneficiary] = await executor
		.select({ legalName: organizations.legalName, tradeName: organizations.tradeName })
		.from(organizations)
		.where(eq(organizations.id, raffle.beneficiaryId));
	const [operator] = await executor
		.select({ legalName: organizations.legalName, tradeName: organizations.tradeName })
		.from(organizations)
		.where(eq(organizations.id, raffle.operatorId));
	return { raffle, prizes: raffleprizes, rule: rule ?? null, beneficiary, operator };
}

/** The raffle the landing features: the open one first, then the latest published. */
export async function featuredRaffle(executor: Executor) {
	const [open] = await executor
		.select({ slug: raffles.publicSlug })
		.from(raffles)
		.where(inArray(raffles.status, PUBLIC_STATUSES))
		.orderBy(
			sql`case when ${raffles.status} = 'sales_open' then 0 else 1 end`,
			desc(raffles.publishedAt)
		)
		.limit(1);
	return open ? getPublicRaffle(executor, open.slug) : null;
}

/** Numbers that cannot be bought right now (sold, pending payment or awarded). */
export async function takenNumbers(executor: Executor, raffleId: string): Promise<string[]> {
	const rows = await executor
		.select({ number: tickets.normalizedNumber })
		.from(tickets)
		.where(
			and(
				eq(tickets.raffleId, raffleId),
				notInArray(tickets.status, ['available', 'voided', 'refunded'])
			)
		);
	return rows.map((row) => row.number);
}

export async function salesSummary(executor: Executor, raffleId: string) {
	const rows = await executor
		.select({ status: tickets.status, count: sql<number>`count(*)::int` })
		.from(tickets)
		.where(eq(tickets.raffleId, raffleId))
		.groupBy(tickets.status);
	return Object.fromEntries(rows.map((row) => [row.status, row.count])) as Record<string, number>;
}

/** Raffles of the organisations where the actor has any role (panel). */
export async function rafflesForActor(executor: Executor, actor: Actor) {
	return executor
		.select({ raffle: raffles })
		.from(raffles)
		.where(
			sql`${raffles.operatorId} in (select organization_id from app.organization_memberships where user_id = ${actor.id} and is_active)`
		)
		.orderBy(desc(raffles.createdAt))
		.then((rows) => rows.map((row) => row.raffle));
}

export async function raffleDetail(executor: Executor, actor: Actor, raffleId: string) {
	const raffle = await getRaffle(executor, raffleId);
	await requireOrgRole(executor, actor, raffle.operatorId, READ_ONLY_ROLES);
	const [prizeRows, rules, documents, summary, manifest] = await Promise.all([
		executor
			.select()
			.from(prizes)
			.where(eq(prizes.raffleId, raffle.id))
			.orderBy(asc(prizes.position)),
		executor
			.select()
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.raffleId, raffle.id))
			.orderBy(desc(drawRuleVersions.version)),
		raffleDocuments(executor, raffle),
		salesSummary(executor, raffle.id),
		executor.select().from(eligibilityManifests).where(eq(eligibilityManifests.raffleId, raffle.id))
	]);
	return { raffle, prizes: prizeRows, rules, documents, summary, manifest: manifest[0] ?? null };
}
