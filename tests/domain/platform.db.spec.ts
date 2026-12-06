/** Ports of Django's organizations and api tests, the full lifecycle, cron endpoints and ops scripts. */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	organizationMemberships,
	organizations,
	orders,
	raffles
} from '../../src/lib/server/db/schema';
import {
	addMember,
	createOrganization,
	setMemberActive
} from '../../src/lib/server/domain/organizations/service';
import { createCheckout } from '../../src/lib/server/domain/ticketing/service';
import { processPaymentWebhook } from '../../src/lib/server/domain/payments/service';
import {
	publishRaffle,
	openRaffleSales,
	closeRaffleSales,
	addDrawRule,
	addPrize,
	createRaffleDraft
} from '../../src/lib/server/domain/raffles/service';
import {
	ingestOfficialResult,
	validateOfficialResult,
	calculateRaffleAward,
	reviewRaffleAward
} from '../../src/lib/server/domain/official-results/service';
import {
	claimPrize,
	verifyPrizeReceipt,
	dispatchPrize,
	confirmPrizeDelivery
} from '../../src/lib/server/domain/fulfilment/service';
import { verifyAuditChain } from '../../src/lib/server/domain/audit/service';
import { unbalancedTransactions } from '../../src/lib/server/domain/ledger/service';
import { POST as cronExpire } from '../../src/routes/api/cron/expire-orders/+server';
import { POST as cronPurge } from '../../src/routes/api/cron/purge-personal-data/+server';
import { call } from '../harness/api';
import { expectDbError, useDomain } from '../harness/domain';

const t = useDomain();

describe('organisations (Django OrganizationModelTests)', () => {
	const make = (taxIdentifier: string, countryCode = 'UY') =>
		createOrganization(t.db, {
			actor: t.staff,
			legalName: `Org ${taxIdentifier}${countryCode}`,
			organizationType: 'beneficiary',
			taxIdentifier,
			countryCode,
			legalAddress: 'Montevideo',
			contactEmail: 'o@example.com'
		});

	it('the tax identifier is unique per country', async () => {
		await make('211111110011');
		await expect(make('211111110011')).rejects.toThrow(/already exists/);
	});
	it('the same tax identifier is allowed in another country', async () => {
		await make('211111110011');
		await expect(make('211111110011', 'AR')).resolves.toBeTruthy();
	});
	it('a blank tax identifier may repeat', async () => {
		await make('');
		await expect(make('')).resolves.toBeTruthy();
	});
	it('rejects a malformed tax identifier', async () => {
		await expect(make('21 11<script>')).rejects.toThrow(/Invalid tax identifier/);
	});
	it('only platform admins create organisations', async () => {
		await expect(
			createOrganization(t.db, {
				actor: t.owner,
				legalName: 'X',
				organizationType: 'operator',
				legalAddress: 'x',
				contactEmail: 'x@example.com'
			})
		).rejects.toMatchObject({ status: 403 });
	});
});

describe('memberships (Django MembershipModelTests)', () => {
	it('a role is unique per user and organisation (re-adding reactivates it)', async () => {
		await addMember(t.db, {
			actor: t.owner,
			organizationId: t.operator.id,
			userId: t.stranger.id,
			role: 'finance'
		});
		await addMember(t.db, {
			actor: t.owner,
			organizationId: t.operator.id,
			userId: t.stranger.id,
			role: 'finance'
		});
		const rows = await t.db
			.select()
			.from(organizationMemberships)
			.where(eq(organizationMemberships.userId, t.stranger.id));
		expect(rows).toHaveLength(1);
		await expectDbError(
			t.db
				.insert(organizationMemberships)
				.values({ organizationId: t.operator.id, userId: t.stranger.id, role: 'finance' }),
			/uq_organization_membership_role/
		);
	});
	it('a user may hold several roles', async () => {
		await addMember(t.db, {
			actor: t.owner,
			organizationId: t.operator.id,
			userId: t.stranger.id,
			role: 'finance'
		});
		await addMember(t.db, {
			actor: t.owner,
			organizationId: t.operator.id,
			userId: t.stranger.id,
			role: 'support'
		});
		expect(
			await t.db
				.select()
				.from(organizationMemberships)
				.where(eq(organizationMemberships.userId, t.stranger.id))
		).toHaveLength(2);
	});
	it('only owners (or platform admins) manage members, and the last owner stays', async () => {
		await expect(
			addMember(t.db, {
				actor: t.compliance,
				organizationId: t.operator.id,
				userId: t.stranger.id,
				role: 'support'
			})
		).rejects.toMatchObject({ status: 403 });
		const [ownerRow] = await t.db
			.select()
			.from(organizationMemberships)
			.where(eq(organizationMemberships.userId, t.owner.id));
		await expect(
			setMemberActive(t.db, { actor: t.owner, membershipId: ownerRow.id, isActive: false })
		).rejects.toThrow(/at least one owner/);
	});
});

describe('cron endpoints', () => {
	it('require the cron secret', async () => {
		expect((await call(cronExpire, { db: t.db, body: {} })).status).toBe(401);
		expect(
			(
				await call(cronExpire, {
					db: t.db,
					body: {},
					headers: { authorization: 'Bearer wrong-secret-0000000' }
				})
			).status
		).toBe(401);
	});

	it('expire reservations and close raffles whose sales window ended', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		const { order } = await t.sell(raffle, t.buyer, ['05'], 'pending_payment', 'pending_payment');
		await t.db
			.update(orders)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(orders.id, order.id));
		const ended = await t.makeRaffle({
			status: 'sales_open',
			salesOpenAt: new Date(Date.now() - 2 * 86_400_000),
			salesCloseAt: new Date(Date.now() - 1000)
		});
		const res = await call(cronExpire, {
			db: t.db,
			body: {},
			headers: { authorization: 'Bearer test-cron-secret-1234' }
		});
		expect(res.json).toMatchObject({ expired_orders: 1, closed_raffles: [ended.id] });
		const [closed] = await t.db.select().from(raffles).where(eq(raffles.id, ended.id));
		expect(closed.status).toBe('awaiting_official_result');
	});

	it('the purge endpoint runs the retention policy', async () => {
		const res = await call(cronPurge, {
			db: t.db,
			body: {},
			headers: { authorization: 'Bearer test-cron-secret-1234' }
		});
		expect(res.status).toBe(200);
		expect(res.json).toHaveProperty('anonymized');
	});
});

describe('full lifecycle through the real services (Django FullLifecycleTests)', () => {
	it('draft → publish → sell → close → result → award → claim → receipt → dispatch → deliver', async () => {
		const now = Date.now();
		const drawAt = new Date(Math.floor((now + 3 * 86_400_000) / 1000) * 1000);
		const raffle = await createRaffleDraft(t.db, {
			actor: t.campaignOp,
			operatorId: t.operator.id,
			beneficiaryId: t.beneficiary.id,
			publicSlug: `ciclo-${now}`,
			publicName: 'Ciclo completo',
			publicDescription: 'Rifa de prueba del ciclo completo.',
			currency: 'UYU',
			ticketPrice: '250',
			totalTicketCapacity: 100,
			ticketDigits: 2,
			salesOpenAt: new Date(now),
			salesCloseAt: new Date(now + 2 * 86_400_000),
			officialDrawAt: drawAt,
			allowedDeliveryCountries: ['UY']
		});
		const prize = await addPrize(t.db, {
			actor: t.campaignOp,
			raffleId: raffle.id,
			title: 'Reloj',
			description: 'Automático',
			marketValueAmount: '180000',
			valuationDate: '2026-11-01',
			ownerOrganizationId: t.operator.id,
			deliveryResponsibleId: t.operator.id,
			deliveryCountries: ['UY'],
			deliveryLocationDescription: 'Montevideo',
			deliveryDeadlineDays: 30
		});
		const rule = await addDrawRule(t.db, {
			actor: t.campaignOp,
			raffleId: raffle.id,
			officialSourceType: 'dnlq_lottery',
			officialSourceName: 'Lotería Nacional',
			officialSourceUrl: 'https://www.loteria.gub.uy',
			drawIdentifier: 'Sorteo 1',
			scheduledDrawAt: drawAt,
			sourceField: 'first_prize_number',
			matchingMethod: 'last_n_digits',
			unsoldWinningNumberPolicy: 'Segundo premio de la Lotería.'
		});
		const terms = await t.makeDoc('terms_and_conditions');
		const authorization = await t.makeDoc('authorization');
		await publishRaffle(t.db, {
			actor: t.compliance,
			raffleId: raffle.id,
			legalTermsDocumentId: terms.id,
			regulatoryDocumentId: authorization.id,
			drawRuleId: rule.id,
			prizeIds: [prize.id]
		});
		await openRaffleSales(t.db, { actor: t.owner, raffleId: raffle.id });

		const sale = await createCheckout(t.db, {
			raffleId: raffle.id,
			buyer: t.buyer,
			selectedNumbers: ['37'],
			idempotencyKey: `life-${now}`,
			provider: 'simulated'
		});
		const body = t.webhookBody(
			'payment.approved',
			sale.payment.providerCheckoutId,
			`evt-life-${now}`,
			{ payment_id: 'SIM-LIFE' }
		);
		await processPaymentWebhook(t.db, 'simulated', {
			rawBody: body,
			headers: t.signedHeaders(body),
			query: new URLSearchParams()
		});

		await closeRaffleSales(t.db, { actor: t.campaignOp, raffleId: raffle.id });
		await ingestOfficialResult(t.db, {
			actor: t.compliance,
			raffleId: raffle.id,
			sourceUrl: 'https://www.loteria.gub.uy/r',
			rawValue: '48137',
			evidence: t.evidence()
		});
		await validateOfficialResult(t.db, {
			actor: t.owner,
			raffleId: raffle.id,
			expectedNormalizedValue: '48137'
		});
		const award = await calculateRaffleAward(t.db, { actor: t.compliance, raffleId: raffle.id });
		await reviewRaffleAward(t.db, {
			actor: t.auditor,
			raffleId: raffle.id,
			awardId: award.id,
			approve: true
		});
		await claimPrize(t.db, {
			claimant: t.buyer,
			awardId: award.id,
			deliveryCountry: 'UY',
			recipientName: 'Ana Pérez',
			deliveryAddress: 'Bv. Artigas 1000',
			contactPhone: '099123456',
			identityDocument: {
				bytes: new Uint8Array([0xff, 0xd8, 1]),
				filename: 'ci.jpg',
				contentType: 'image/jpeg'
			}
		});
		await verifyPrizeReceipt(t.db, {
			actor: t.owner,
			awardId: award.id,
			receiptReference: 'SIM-LIFE'
		});
		await dispatchPrize(t.db, {
			actor: t.owner,
			awardId: award.id,
			carrierName: 'Correo Uruguayo',
			trackingNumber: 'CU1UY'
		});
		await confirmPrizeDelivery(t.db, {
			actor: t.owner,
			awardId: award.id,
			proofOfDelivery: {
				bytes: new TextEncoder().encode('%PDF'),
				filename: 'e.pdf',
				contentType: 'application/pdf'
			}
		});

		const [final] = await t.db.select().from(raffles).where(eq(raffles.id, raffle.id));
		expect(final.status).toBe('closed');
		expect((await verifyAuditChain(t.db)).ok).toBe(true);
		expect(await unbalancedTransactions(t.db)).toEqual([]);
		expect(await t.db.select().from(organizations)).toHaveLength(2);
	});
});
