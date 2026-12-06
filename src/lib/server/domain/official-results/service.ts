/**
 * Official results and awards (port of `official_results.application.services`).
 * Separation of duties: who ingests a result cannot validate it, and who
 * calculates an award cannot review it.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, ne, notInArray } from 'drizzle-orm';
import { Conflict, NotFound, PermissionDenied, ValidationError } from '../../common/errors';
import { canonicalHash } from '../../common/hashing';
import { addDays } from '../../common/time';
import { inTransaction, lockForUpdate, type Executor, type Tx } from '../../db/tx';
import {
	awards,
	drawRuleVersions,
	eligibilityManifests,
	officialResultEvidence,
	officialResults,
	prizes,
	raffles,
	tickets,
	type Award,
	type DrawRuleVersion,
	type OfficialResult,
	type Raffle
} from '../../db/schema';
import { getFileStore } from '../../supabase/storage';
import { AWARD_REVIEWERS, RESULT_OPERATORS, requireOrgRole } from '../access';
import { recordEvent } from '../audit/service';
import { assertAcceptableFile } from '../compliance/documents';
import type { Actor } from '../types';
import { loadVerifiedManifest } from './manifests';

export const ADJUDICATOR_VERSION = 'adjudicator-v1';
export const PARSER_VERSION = 'manual-entry-v1';

async function lockRaffle(tx: Tx, raffleId: string): Promise<Raffle> {
	const raffle = await lockForUpdate(tx, raffles, raffleId);
	if (!raffle) throw new NotFound('Raffle not found.');
	return raffle;
}

function event(
	tx: Executor,
	action: string,
	raffle: Raffle,
	actor: Actor | null,
	targetType: string,
	targetId: string,
	payload?: Record<string, unknown>
) {
	return recordEvent(tx, {
		action,
		targetType,
		targetId,
		actor,
		raffleId: raffle.id,
		organizationId: raffle.operatorId,
		payload
	});
}

/** Digits only: "Nº 04.512" → "04512". */
export function normalizeResultValue(raw: string): string {
	return raw.replace(/\D/g, '');
}

export interface IngestInput {
	actor: Actor;
	raffleId: string;
	sourceUrl: string;
	rawValue: string;
	evidence: { bytes: Uint8Array; filename: string; contentType: string };
	evidenceType?:
		| 'official_html'
		| 'official_pdf'
		| 'screenshot'
		| 'official_api_response'
		| 'notarial_record'
		| 'other';
}

export async function ingestOfficialResult(
	executor: Executor,
	input: IngestInput
): Promise<OfficialResult> {
	const normalized = normalizeResultValue(input.rawValue);
	if (!normalized)
		throw new ValidationError('Enter the official winning number.', { raw_value: 'invalid' });
	if (!/^https:\/\//.test(input.sourceUrl)) {
		throw new ValidationError('The source must be an https URL.', { source_url: 'invalid' });
	}
	assertAcceptableFile(input.evidence.bytes, input.evidence.contentType);
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RESULT_OPERATORS);
		if (raffle.status !== 'awaiting_official_result') {
			throw new Conflict('The raffle is not awaiting an official result.');
		}
		const [existing] = await tx
			.select({ id: officialResults.id })
			.from(officialResults)
			.where(eq(officialResults.raffleId, raffle.id));
		if (existing) throw new Conflict('An official result has already been ingested.');
		const [rule] = await tx
			.select()
			.from(drawRuleVersions)
			.where(and(eq(drawRuleVersions.raffleId, raffle.id), eq(drawRuleVersions.isActive, true)));
		if (!rule) throw new ValidationError('The raffle has no active draw rule.');

		const now = new Date();
		const evidenceType =
			input.evidenceType ??
			(input.evidence.contentType === 'application/pdf'
				? 'official_pdf'
				: input.evidence.contentType === 'text/html'
					? 'official_html'
					: 'screenshot');
		const stored = await getFileStore().put(
			'result-evidence',
			`${raffle.id}/${randomUUID()}-${input.evidence.filename.replace(/[^\w.-]/g, '_').slice(-80)}`,
			input.evidence.bytes,
			input.evidence.contentType
		);
		const [evidence] = await tx
			.insert(officialResultEvidence)
			.values({
				raffleId: raffle.id,
				evidenceType,
				sourceUrl: input.sourceUrl,
				capturedAt: now,
				storageKey: stored.storageKey,
				sha256: stored.sha256,
				contentType: stored.contentType,
				sizeBytes: stored.sizeBytes,
				uploadedBy: input.actor.id
			})
			.returning();
		const [result] = await tx
			.insert(officialResults)
			.values({
				raffleId: raffle.id,
				drawRuleId: rule.id,
				evidenceId: evidence.id,
				rawValue: input.rawValue.trim(),
				normalizedValue: normalized,
				parserVersion: PARSER_VERSION,
				extractionMetadata: { ingested_by: input.actor.id, source_url: input.sourceUrl },
				resultSha256: canonicalHash({
					raffle: raffle.id,
					normalized_value: normalized,
					evidence_sha256: stored.sha256
				}),
				extractedAt: now,
				ingestedBy: input.actor.id
			})
			.returning();
		await event(tx, 'official_result.ingested', raffle, input.actor, 'official_result', result.id, {
			evidence_sha256: stored.sha256,
			source_url: input.sourceUrl
		});
		return result;
	});
}

export async function validateOfficialResult(
	executor: Executor,
	input: { actor: Actor; raffleId: string; expectedNormalizedValue: string }
): Promise<OfficialResult> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, AWARD_REVIEWERS);
		const [result] = await tx
			.select()
			.from(officialResults)
			.where(eq(officialResults.raffleId, raffle.id))
			.for('update');
		if (!result) throw new ValidationError('There is no official result to validate.');
		if (result.isValidated) throw new Conflict('The result has already been validated.');
		if (result.ingestedBy === input.actor.id) {
			throw new PermissionDenied(
				'The user who ingested the result cannot validate it.',
				'separation_of_duties'
			);
		}
		if (normalizeResultValue(input.expectedNormalizedValue) !== result.normalizedValue) {
			throw new ValidationError('Does not match the ingested result.', {
				expected_normalized_value: 'mismatch'
			});
		}
		const now = new Date();
		const [updated] = await tx
			.update(officialResults)
			.set({
				isValidated: true,
				validatedAt: now,
				validatedBy: input.actor.id,
				independentlyVerifiedAt: now,
				independentlyVerifiedBy: input.actor.id
			})
			.where(eq(officialResults.id, result.id))
			.returning();
		await tx.update(raffles).set({ status: 'result_validated' }).where(eq(raffles.id, raffle.id));
		await event(tx, 'official_result.validated', raffle, input.actor, 'official_result', result.id);
		return updated;
	});
}

export function matches(
	rule: Pick<DrawRuleVersion, 'matchingMethod' | 'ruleDefinition'>,
	winningValue: string,
	ticketNumber: string
): boolean {
	if (rule.matchingMethod === 'last_n_digits') {
		const n = Number(rule.ruleDefinition.digits ?? ticketNumber.length);
		return winningValue.slice(-n).padStart(n, '0') === ticketNumber.slice(-n);
	}
	return winningValue.padStart(ticketNumber.length, '0') === ticketNumber;
}

export async function calculateRaffleAward(
	executor: Executor,
	input: { actor: Actor; raffleId: string; forceRecalculationReason?: string }
): Promise<Award> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(tx, input.actor, raffle.operatorId, RESULT_OPERATORS);
		if (raffle.status !== 'result_validated') {
			throw new Conflict('The official result has not been validated yet.');
		}
		const [result] = await tx
			.select()
			.from(officialResults)
			.where(eq(officialResults.raffleId, raffle.id));
		const [manifest] = await tx
			.select()
			.from(eligibilityManifests)
			.where(eq(eligibilityManifests.raffleId, raffle.id));
		if (!result || !manifest)
			throw new Conflict('The result or the eligibility manifest is missing.');

		const existing = await tx.select().from(awards).where(eq(awards.raffleId, raffle.id));
		const live = existing.filter((award) => award.status !== 'cancelled');
		if (live.length) {
			if (!input.forceRecalculationReason) {
				throw new Conflict('An award already exists; provide a reason for recalculating.');
			}
			if (live.some((award) => award.status !== 'pending_review')) {
				throw new Conflict('The award has already been confirmed.');
			}
		}
		if (existing.length) await tx.delete(awards).where(eq(awards.raffleId, raffle.id));

		const [prize] = await tx
			.select()
			.from(prizes)
			.where(and(eq(prizes.raffleId, raffle.id), ne(prizes.status, 'cancelled')))
			.orderBy(asc(prizes.position))
			.limit(1);
		if (!prize) throw new ValidationError('There are no prizes left to award.');

		// The draw runs over the tickets in the frozen manifest, and only after confirming
		// that neither the file nor the database changed since sales closed.
		const manifestNumbers = await loadVerifiedManifest(manifest);
		const eligible = await tx
			.select()
			.from(tickets)
			.where(and(eq(tickets.raffleId, raffle.id), eq(tickets.status, 'eligible')))
			.orderBy(asc(tickets.normalizedNumber));
		if (eligible.map((ticket) => ticket.normalizedNumber).join(',') !== manifestNumbers.join(',')) {
			throw new Conflict('Eligible tickets no longer match the eligibility manifest.');
		}
		const [rule] = await tx
			.select()
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.id, result.drawRuleId));
		const winner = eligible.find((ticket) =>
			matches(rule, result.normalizedValue, ticket.normalizedNumber)
		);
		if (!winner) {
			// Parity with Django: the unsold-number policy is applied by the operator, not automated.
			throw new ValidationError(
				`No eligible ticket matches; apply the redraw policy: ${rule.unsoldWinningNumberPolicy}`,
				{
					policy: rule.unsoldWinningNumberPolicy
				}
			);
		}

		const now = new Date();
		const payload = {
			raffle: raffle.id,
			rule_sha256: rule.ruleSha256,
			manifest_sha256: manifest.sha256,
			result_sha256: result.resultSha256,
			winning_ticket: winner.normalizedNumber,
			prize: prize.id
		};
		const [award] = await tx
			.insert(awards)
			.values({
				raffleId: raffle.id,
				prizeId: prize.id,
				ticketId: winner.id,
				officialResultId: result.id,
				eligibilityManifestId: manifest.id,
				adjudicationPayload: {
					...payload,
					calculated_by: input.actor.id,
					recalculation_reason: input.forceRecalculationReason ?? ''
				},
				adjudicationSha256: canonicalHash({ ...payload, calculated_at: now }),
				adjudicatorVersion: ADJUDICATOR_VERSION,
				calculatedAt: now,
				calculatedBy: input.actor.id,
				claimDeadlineAt: addDays(now, prize.deliveryDeadlineDays)
			})
			.returning();
		await event(tx, 'award.calculated', raffle, input.actor, 'award', award.id, payload);
		return award;
	});
}

export async function reviewRaffleAward(
	executor: Executor,
	input: { actor: Actor; raffleId: string; awardId: string; approve: boolean; reviewNote?: string }
): Promise<Award> {
	return inTransaction(executor, async (tx) => {
		const raffle = await lockRaffle(tx, input.raffleId);
		await requireOrgRole(
			tx,
			input.actor,
			raffle.operatorId,
			AWARD_REVIEWERS,
			'You do not have permission to review this award.'
		);
		const [award] = await tx
			.select()
			.from(awards)
			.where(and(eq(awards.id, input.awardId), eq(awards.raffleId, raffle.id)))
			.for('update');
		if (!award) throw new ValidationError('Award not found.', { award_id: 'not_found' });
		if (award.status !== 'pending_review')
			throw new Conflict('The award has already been reviewed.');
		if (award.calculatedBy === input.actor.id) {
			throw new PermissionDenied(
				'The user who calculated the award cannot review it.',
				'separation_of_duties'
			);
		}
		const now = new Date();
		const [updated] = await tx
			.update(awards)
			.set({
				reviewedAt: now,
				reviewedBy: input.actor.id,
				status: input.approve ? 'announced' : 'cancelled',
				announcedAt: input.approve ? now : null
			})
			.where(eq(awards.id, award.id))
			.returning();
		if (input.approve) {
			await tx
				.update(tickets)
				.set({ status: 'not_winner' })
				.where(and(eq(tickets.raffleId, raffle.id), eq(tickets.status, 'eligible')));
			await tx.update(tickets).set({ status: 'winner' }).where(eq(tickets.id, award.ticketId));
			await tx.update(prizes).set({ status: 'reserved' }).where(eq(prizes.id, award.prizeId));
			await tx.update(raffles).set({ status: 'awarded' }).where(eq(raffles.id, raffle.id));
		}
		await event(
			tx,
			input.approve ? 'award.approved' : 'award.rejected',
			raffle,
			input.actor,
			'award',
			award.id,
			{
				note: input.reviewNote ?? ''
			}
		);
		return updated;
	});
}

// --- Queries ---------------------------------------------------------------------

export async function resultsOverview(executor: Executor, raffleId: string) {
	const [result] = await executor
		.select()
		.from(officialResults)
		.where(eq(officialResults.raffleId, raffleId));
	const evidence = result?.evidenceId
		? (
				await executor
					.select()
					.from(officialResultEvidence)
					.where(eq(officialResultEvidence.id, result.evidenceId))
			)[0]
		: null;
	const awardRows = await executor
		.select({
			award: awards,
			ticket: { number: tickets.number, ownerId: tickets.ownerId },
			prize: { title: prizes.title }
		})
		.from(awards)
		.innerJoin(tickets, eq(tickets.id, awards.ticketId))
		.innerJoin(prizes, eq(prizes.id, awards.prizeId))
		.where(eq(awards.raffleId, raffleId))
		.orderBy(desc(awards.calculatedAt));
	const [manifest] = await executor
		.select()
		.from(eligibilityManifests)
		.where(eq(eligibilityManifests.raffleId, raffleId));
	return {
		result: result ?? null,
		evidence: evidence ?? null,
		awards: awardRows,
		manifest: manifest ?? null
	};
}

/** Announced awards whose winner is this user (player area). */
export async function awardsForWinner(executor: Executor, userId: string) {
	return executor
		.select({
			award: awards,
			ticket: tickets,
			prize: prizes,
			raffle: {
				publicName: raffles.publicName,
				allowedDeliveryCountries: raffles.allowedDeliveryCountries
			}
		})
		.from(awards)
		.innerJoin(tickets, eq(tickets.id, awards.ticketId))
		.innerJoin(prizes, eq(prizes.id, awards.prizeId))
		.innerJoin(raffles, eq(raffles.id, awards.raffleId))
		.where(and(eq(tickets.ownerId, userId), inArray(awards.status, ['announced', 'claimed'])))
		.orderBy(desc(awards.announcedAt));
}

/** Public winner announcement for the landing (number only, no personal data). */
export async function publicWinners(executor: Executor, raffleId: string) {
	return executor
		.select({ number: tickets.number, prize: prizes.title, announcedAt: awards.announcedAt })
		.from(awards)
		.innerJoin(tickets, eq(tickets.id, awards.ticketId))
		.innerJoin(prizes, eq(prizes.id, awards.prizeId))
		.where(
			and(
				eq(awards.raffleId, raffleId),
				notInArray(awards.status, ['pending_review', 'confirmed', 'cancelled'])
			)
		);
}
