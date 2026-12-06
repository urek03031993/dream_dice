/** Ports of Django's official_results and fulfilment tests, plus the receipt rule for Uruguay. */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	awards,
	eligibilityManifests,
	officialResults,
	payments,
	prizeFulfilments,
	raffles,
	tickets,
	type Award
} from '../../src/lib/server/db/schema';
import {
	calculateRaffleAward,
	ingestOfficialResult,
	matches,
	reviewRaffleAward,
	validateOfficialResult
} from '../../src/lib/server/domain/official-results/service';
import {
	claimPrize,
	confirmPrizeDelivery,
	dispatchPrize,
	forfeitAward,
	verifyPrizeReceipt
} from '../../src/lib/server/domain/fulfilment/service';
import { POST as claimEndpoint } from '../../src/routes/api/v1/me/awards/[id]/claim/+server';
import { call } from '../harness/api';
import { expectDbError, useDomain } from '../harness/domain';

const t = useDomain();

const photo = () => ({
	bytes: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]),
	filename: 'id.jpg',
	contentType: 'image/jpeg'
});
const ingest = (raffleId: string, actor = t.compliance, rawValue = '1207') =>
	ingestOfficialResult(t.db, {
		actor,
		raffleId,
		sourceUrl: 'https://www.loteria.gub.uy/resultados',
		rawValue,
		evidence: t.evidence()
	});

describe('matching rule (Django MatchingRuleTests)', () => {
	it('exact pads the winning value', () => {
		expect(matches({ matchingMethod: 'exact', ruleDefinition: {} }, '7', '07')).toBe(true);
	});
	it('last n digits', () => {
		expect(
			matches({ matchingMethod: 'last_n_digits', ruleDefinition: { digits: 2 } }, '41207', '07')
		).toBe(true);
		expect(
			matches({ matchingMethod: 'last_n_digits', ruleDefinition: { digits: 2 } }, '41208', '07')
		).toBe(false);
	});
	it('last n digits with a short value', () => {
		expect(
			matches({ matchingMethod: 'last_n_digits', ruleDefinition: { digits: 2 } }, '7', '07')
		).toBe(true);
	});
});

describe('ingest official result (Django IngestOfficialResultApiTests)', () => {
	it('ingests the result with its evidence file and hash', async () => {
		const raffle = await t.awaitingResult();
		const result = await ingest(raffle.id);
		expect(result).toMatchObject({
			normalizedValue: '1207',
			isValidated: false,
			ingestedBy: t.compliance.id
		});
		expect(result.resultSha256).toHaveLength(64);
		expect([...t.store.files.keys()].some((k) => k.startsWith('result-evidence/'))).toBe(true);
	});
	it('cannot ingest twice', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		await expect(ingest(raffle.id)).rejects.toMatchObject({ status: 409 });
	});
	it('requires the awaiting-result status', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await expect(ingest(raffle.id)).rejects.toMatchObject({ status: 409 });
	});
	it('requires an active rule', async () => {
		const raffle = await t.awaitingResult();
		await t.tamper((db) =>
			db.update(raffles).set({ status: 'draft' }).where(eq(raffles.id, raffle.id))
		);
		const { drawRuleVersions } = await import('../../src/lib/server/db/schema');
		await t.db
			.update(drawRuleVersions)
			.set({ isActive: false })
			.where(eq(drawRuleVersions.raffleId, raffle.id));
		await t.db
			.update(raffles)
			.set({ status: 'awaiting_official_result' })
			.where(eq(raffles.id, raffle.id));
		await expect(ingest(raffle.id)).rejects.toThrow(/no active draw rule/);
	});
	it('rejects invalid evidence (empty file, wrong type)', async () => {
		const raffle = await t.awaitingResult();
		await expect(
			ingestOfficialResult(t.db, {
				actor: t.compliance,
				raffleId: raffle.id,
				sourceUrl: 'https://x.uy',
				rawValue: '1',
				evidence: { bytes: new Uint8Array(), filename: 'x', contentType: 'text/html' }
			})
		).rejects.toThrow(/empty/);
		await expect(
			ingestOfficialResult(t.db, {
				actor: t.compliance,
				raffleId: raffle.id,
				sourceUrl: 'https://x.uy',
				rawValue: '1',
				evidence: {
					bytes: new Uint8Array([1]),
					filename: 'x.exe',
					contentType: 'application/x-msdownload'
				}
			})
		).rejects.toThrow(/Unsupported/);
	});
	it('an auditor cannot ingest', async () => {
		const raffle = await t.awaitingResult();
		await expect(ingest(raffle.id, t.auditor)).rejects.toMatchObject({ status: 403 });
	});
	it('evidence is immutable', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		const { officialResultEvidence } = await import('../../src/lib/server/db/schema');
		await expectDbError(t.db.update(officialResultEvidence).set({ sha256: 'x' }), /immutable/);
	});
});

describe('validate official result (Django ValidateOfficialResultApiTests)', () => {
	it('a second reviewer validates', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		const result = await validateOfficialResult(t.db, {
			actor: t.owner,
			raffleId: raffle.id,
			expectedNormalizedValue: '1207'
		});
		expect(result).toMatchObject({ isValidated: true, validatedBy: t.owner.id });
		expect((await t.reload(raffle.id)).status).toBe('result_validated');
	});
	it('the ingesting user cannot validate', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		await expect(
			validateOfficialResult(t.db, {
				actor: t.compliance,
				raffleId: raffle.id,
				expectedNormalizedValue: '1207'
			})
		).rejects.toMatchObject({ code: 'separation_of_duties' });
	});
	it('a campaign operator cannot validate', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		await expect(
			validateOfficialResult(t.db, {
				actor: t.campaignOp,
				raffleId: raffle.id,
				expectedNormalizedValue: '1207'
			})
		).rejects.toMatchObject({ status: 403 });
	});
	it('rejects a mismatching value', async () => {
		const raffle = await t.awaitingResult();
		await ingest(raffle.id);
		await expect(
			validateOfficialResult(t.db, {
				actor: t.owner,
				raffleId: raffle.id,
				expectedNormalizedValue: '9999'
			})
		).rejects.toMatchObject({ status: 400 });
	});
	it('cannot validate twice', async () => {
		const raffle = await t.validatedResult();
		await expect(
			validateOfficialResult(t.db, {
				actor: t.auditor,
				raffleId: raffle.id,
				expectedNormalizedValue: '1207'
			})
		).rejects.toMatchObject({ status: 409 });
	});
	it('requires an ingested result', async () => {
		const raffle = await t.awaitingResult();
		await expect(
			validateOfficialResult(t.db, {
				actor: t.owner,
				raffleId: raffle.id,
				expectedNormalizedValue: '1207'
			})
		).rejects.toThrow(/no official result/);
	});
});

describe('calculate award (Django CalculateAwardApiTests)', () => {
	it('calculates the winner (buyer ticket 07)', async () => {
		const award = await t.calculatedAward();
		const [ticket] = await t.db.select().from(tickets).where(eq(tickets.id, award.ticketId));
		expect(ticket.number).toBe('07');
		expect(award.status).toBe('pending_review');
		expect(award.adjudicationSha256).toHaveLength(64);
	});
	it('requires a validated result', async () => {
		const raffle = await t.awaitingResult();
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id })
		).rejects.toMatchObject({ status: 409 });
	});
	it('no matching ticket points to the redraw policy', async () => {
		const raffle = await t.validatedResult('5599');
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id })
		).rejects.toThrow(/redraw policy: Redraw using/);
	});
	it('recalculation requires a reason', async () => {
		const award = await t.calculatedAward();
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: award.raffleId })
		).rejects.toThrow(/provide a reason/);
	});
	it('recalculation with a reason replaces the pending award', async () => {
		const award = await t.calculatedAward();
		const again = await calculateRaffleAward(t.db, {
			actor: t.compliance,
			raffleId: award.raffleId,
			forceRecalculationReason: 'typo'
		});
		expect(again.id).not.toBe(award.id);
		expect(
			await t.db.select().from(awards).where(eq(awards.raffleId, award.raffleId))
		).toHaveLength(1);
	});
	it('an auditor cannot calculate', async () => {
		const raffle = await t.validatedResult();
		await expect(
			calculateRaffleAward(t.db, { actor: t.auditor, raffleId: raffle.id })
		).rejects.toMatchObject({ status: 403 });
	});
});

describe('review award (Django ReviewAwardApiTests)', () => {
	it('approval announces the winner', async () => {
		const award = await t.announcedAward();
		expect(award.status).toBe('announced');
		const rows = await t.db.select().from(tickets).where(eq(tickets.raffleId, award.raffleId));
		expect(rows.find((x) => x.number === '07')?.status).toBe('winner');
		expect(rows.find((x) => x.number === '42')?.status).toBe('not_winner');
		expect((await t.reload(award.raffleId)).status).toBe('awarded');
	});
	it('rejection allows recalculation', async () => {
		const award = await t.calculatedAward();
		await reviewRaffleAward(t.db, {
			actor: t.auditor,
			raffleId: award.raffleId,
			awardId: award.id,
			approve: false
		});
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: award.raffleId })
		).resolves.toBeTruthy();
	});
	it('the calculating user cannot review', async () => {
		const award = await t.calculatedAward();
		await expect(
			reviewRaffleAward(t.db, {
				actor: t.compliance,
				raffleId: award.raffleId,
				awardId: award.id,
				approve: true
			})
		).rejects.toMatchObject({ code: 'separation_of_duties' });
	});
	it('a campaign operator cannot review', async () => {
		const award = await t.calculatedAward();
		await expect(
			reviewRaffleAward(t.db, {
				actor: t.campaignOp,
				raffleId: award.raffleId,
				awardId: award.id,
				approve: true
			})
		).rejects.toMatchObject({ status: 403 });
	});
	it('cannot review twice', async () => {
		const award = await t.announcedAward();
		await expect(
			reviewRaffleAward(t.db, {
				actor: t.owner,
				raffleId: award.raffleId,
				awardId: award.id,
				approve: true
			})
		).rejects.toMatchObject({ status: 409 });
	});
	it('an award of another raffle is rejected', async () => {
		const award = await t.calculatedAward();
		const other = await t.makeRaffle({ status: 'result_validated' });
		await expect(
			reviewRaffleAward(t.db, {
				actor: t.auditor,
				raffleId: other.id,
				awardId: award.id,
				approve: true
			})
		).rejects.toMatchObject({ status: 400 });
	});
});

describe('manifest integrity (Django ManifestIntegrityTests)', () => {
	it('a tampered manifest file blocks the award', async () => {
		const raffle = await t.validatedResult();
		const [manifest] = await t.db
			.select()
			.from(eligibilityManifests)
			.where(eq(eligibilityManifests.raffleId, raffle.id));
		t.store.files.set(
			manifest.storageKey,
			new TextEncoder().encode(`{"raffle_id":"${raffle.id}","tickets":["07"]}`)
		);
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id })
		).rejects.toThrow(/integrity check/);
	});
	it('a missing manifest blocks the award', async () => {
		const raffle = await t.validatedResult();
		t.store.files.clear();
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id })
		).rejects.toThrow(/missing/);
	});
	it('tickets changed after the freeze block the award', async () => {
		const raffle = await t.validatedResult();
		await t.sell(raffle, t.otherBuyer, ['99'], 'eligible');
		await expect(
			calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id })
		).rejects.toThrow(/no longer match/);
	});
	it('the manifest is write-once', async () => {
		const raffle = await t.awaitingResult();
		const [manifest] = await t.db
			.select()
			.from(eligibilityManifests)
			.where(eq(eligibilityManifests.raffleId, raffle.id));
		await expect(
			t.store.put(
				'manifests',
				manifest.storageKey.replace('manifests/', ''),
				new Uint8Array([1]),
				'application/json'
			)
		).rejects.toThrow(/already exists/);
	});
});

async function withApprovedPayment(award: Award, provider: 'simulated' | 'manual' = 'simulated') {
	const [ticket] = await t.db.select().from(tickets).where(eq(tickets.id, award.ticketId));
	await t.db.insert(payments).values({
		orderId: ticket.orderId!,
		provider,
		providerPaymentId: 'PSP-WIN-1',
		status: 'approved',
		currency: 'UYU',
		amount: '200.00'
	});
	return ticket;
}

const claim = (awardId: string, user = t.buyer, overrides: Record<string, unknown> = {}) =>
	claimPrize(t.db, {
		claimant: user,
		awardId,
		deliveryCountry: 'UY',
		recipientName: 'Ana Pérez',
		deliveryAddress: 'Bv. Artigas 1000, Montevideo',
		contactPhone: '099123456',
		identityDocument: photo(),
		...overrides
	});

describe('claim prize (Django ClaimPrizeApiTests)', () => {
	it('the winner claims the prize; delivery details are encrypted', async () => {
		const award = await t.announcedAward();
		const fulfilment = await claim(award.id);
		expect(fulfilment).toMatchObject({ status: 'claimed', recipientName: 'Ana Pérez' });
		const [raw] = await t.db.execute<{ address: string }>(
			(await import('drizzle-orm'))
				.sql`select delivery_address as address from app.prize_fulfilments where id = ${fulfilment.id}`
		);
		expect(raw.address).toMatch(/^v1\./);
		const [row] = await t.db.select().from(awards).where(eq(awards.id, award.id));
		expect(row.status).toBe('claimed');
	});
	it('another user cannot claim', async () => {
		const award = await t.announcedAward();
		await expect(claim(award.id, t.otherBuyer)).rejects.toMatchObject({ status: 403 });
	});
	it('anonymous cannot claim (API)', async () => {
		const award = await t.announcedAward();
		expect(
			(await call(claimEndpoint, { db: t.db, params: { id: award.id }, form: new FormData() }))
				.status
		).toBe(401);
	});
	it('an unknown award is not found', async () => {
		await expect(claim(crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
	});
	it('cannot claim before the announcement', async () => {
		const award = await t.calculatedAward();
		await expect(claim(award.id)).rejects.toMatchObject({ status: 409 });
	});
	it('cannot claim after the deadline', async () => {
		const award = await t.announcedAward();
		await t.db
			.update(awards)
			.set({ claimDeadlineAt: new Date(Date.now() - 1000) })
			.where(eq(awards.id, award.id));
		await expect(claim(award.id)).rejects.toThrow(/expired/);
	});
	it('rejects a country not allowed by the raffle', async () => {
		const award = await t.announcedAward();
		await expect(claim(award.id, t.buyer, { deliveryCountry: 'CU' })).rejects.toMatchObject({
			status: 400
		});
	});
	it('rejects an identity document of an unsupported type', async () => {
		const award = await t.announcedAward();
		await expect(
			claim(award.id, t.buyer, {
				identityDocument: {
					bytes: new Uint8Array([1]),
					filename: 'x.html',
					contentType: 'text/html'
				}
			})
		).rejects.toThrow(/Unsupported/);
	});
	it('cannot claim twice', async () => {
		const award = await t.announcedAward();
		await claim(award.id);
		await expect(claim(award.id)).rejects.toMatchObject({ status: 409 });
	});
});

describe('receipt verification, dispatch and delivery (Django DispatchAndDeliveryApiTests + Uruguay receipt rule)', () => {
	async function claimed() {
		const award = await t.announcedAward();
		await withApprovedPayment(award);
		await claim(award.id);
		return award;
	}
	const proof = () => ({
		bytes: new TextEncoder().encode('%PDF-1.4 proof'),
		filename: 'entrega.pdf',
		contentType: 'application/pdf'
	});
	const verify = (awardId: string, ref = 'PSP-WIN-1', actor = t.owner) =>
		verifyPrizeReceipt(t.db, { actor, awardId, receiptReference: ref });
	const dispatch = (
		awardId: string,
		actor = t.owner,
		customsDocument: ReturnType<typeof proof> | null = null
	) =>
		dispatchPrize(t.db, {
			actor,
			awardId,
			carrierName: 'Correo Uruguayo',
			trackingNumber: 'CU123456789UY',
			customsDocument
		});

	it('verifies the receipt against the reconciled payment', async () => {
		const award = await claimed();
		await expect(verify(award.id, 'WRONG-REF')).rejects.toMatchObject({ status: 400 });
		const fulfilment = await verify(award.id, 'psp-win-1');
		expect(fulfilment.receiptVerifiedBy).toBe(t.owner.id);
	});

	it('an orphan payment cannot be verified: the prize is forfeited instead', async () => {
		const award = await t.announcedAward();
		await claim(award.id);
		await expect(verify(award.id)).rejects.toThrow(/orphan/);
		const forfeited = await forfeitAward(t.db, {
			actor: t.compliance,
			awardId: award.id,
			reason: 'Sin pago conciliado'
		});
		expect(forfeited.status).toBe('forfeited');
	});

	it('dispatches a claimed prize after receipt verification', async () => {
		const award = await claimed();
		await expect(dispatch(award.id)).rejects.toThrow(/Verify the original payment receipt/);
		await verify(award.id);
		const fulfilment = await dispatch(award.id);
		expect(fulfilment).toMatchObject({ status: 'dispatched', trackingNumber: 'CU123456789UY' });
		expect((await t.reload(award.raffleId)).status).toBe('fulfilment_in_progress');
	});

	it('cannot dispatch an unclaimed prize', async () => {
		const award = await t.announcedAward();
		await expect(dispatch(award.id)).rejects.toThrow(/not been claimed/);
	});

	it('cannot dispatch twice', async () => {
		const award = await claimed();
		await verify(award.id);
		await dispatch(award.id);
		await expect(dispatch(award.id)).rejects.toMatchObject({ status: 409 });
	});

	it('an international dispatch requires a customs document', async () => {
		await t.db.update(raffles).set({ allowedDeliveryCountries: ['UY', 'CU'] });
		const award = await t.announcedAward();
		await t.db
			.update(raffles)
			.set({ allowedDeliveryCountries: ['UY', 'CU'] })
			.where(eq(raffles.id, award.raffleId));
		await withApprovedPayment(award);
		await claim(award.id, t.buyer, { deliveryCountry: 'CU' });
		await verify(award.id);
		await expect(dispatch(award.id)).rejects.toThrow(/international/);
		await expect(dispatch(award.id, t.owner, proof())).resolves.toMatchObject({
			status: 'dispatched'
		});
	});

	it('the buyer cannot dispatch', async () => {
		const award = await claimed();
		await verify(award.id);
		await expect(dispatch(award.id, t.buyer)).rejects.toMatchObject({ status: 403 });
	});

	it('the winner cannot verify their own receipt', async () => {
		const award = await claimed();
		await t.member(t.buyer, 'logistics');
		await expect(verify(award.id, 'PSP-WIN-1', t.buyer)).rejects.toMatchObject({
			code: 'separation_of_duties'
		});
	});

	it('confirms delivery and closes the raffle', async () => {
		const award = await claimed();
		await verify(award.id);
		await dispatch(award.id);
		const delivered = await confirmPrizeDelivery(t.db, {
			actor: t.owner,
			awardId: award.id,
			proofOfDelivery: proof()
		});
		expect(delivered.status).toBe('delivered');
		expect((await t.reload(award.raffleId)).status).toBe('closed');
	});

	it('cannot confirm before dispatch', async () => {
		const award = await claimed();
		await expect(
			confirmPrizeDelivery(t.db, { actor: t.owner, awardId: award.id, proofOfDelivery: proof() })
		).rejects.toThrow(/not been dispatched/);
	});

	it('rejects a proof of delivery of an unsupported type', async () => {
		const award = await claimed();
		await verify(award.id);
		await dispatch(award.id);
		await expect(
			confirmPrizeDelivery(t.db, {
				actor: t.owner,
				awardId: award.id,
				proofOfDelivery: {
					bytes: new Uint8Array([1]),
					filename: 'x',
					contentType: 'application/zip'
				}
			})
		).rejects.toThrow(/Unsupported/);
	});
});

describe('official results are linked to evidence', () => {
	it('stores the evidence id and hash on the result', async () => {
		const raffle = await t.awaitingResult();
		const result = await ingest(raffle.id);
		const [row] = await t.db
			.select()
			.from(officialResults)
			.where(and(eq(officialResults.id, result.id)));
		expect(row.evidenceId).toBeTruthy();
		expect(await t.db.select().from(prizeFulfilments)).toHaveLength(0);
	});
});
