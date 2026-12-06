/** Ports of Django's accounts tests (registration, purchase gate, limits, exclusion, KYC, data rights). */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	activeSelfExclusion,
	anonymizeUser,
	assertCanPurchase,
	createPlayerProfile,
	effectiveLimits,
	exportPersonalData,
	findProfile,
	recordConsent,
	redactOperationalData,
	requestErasure,
	reviewKyc,
	selfExclude,
	setAccountStatus,
	setSpendingLimit,
	submitKyc,
	validateRegistration
} from '../../src/lib/server/domain/accounts/service';
import {
	auditEvents,
	orders,
	playerProfiles,
	selfExclusions,
	spendingLimits,
	tickets
} from '../../src/lib/server/db/schema';
import { recordEvent } from '../../src/lib/server/domain/audit/service';
import { overrideConfig } from '../../src/lib/server/runtime';
import { addDays } from '../../src/lib/server/common/time';
import { GET as myProfile } from '../../src/routes/api/v1/me/profile/+server';
import { POST as myLimits } from '../../src/routes/api/v1/me/spending-limits/+server';
import { POST as reviewEndpoint } from '../../src/routes/api/v1/staff/kyc/[profileId]/review/+server';
import { GET as pendingEndpoint } from '../../src/routes/api/v1/staff/kyc/pending/+server';
import { GET as exportEndpoint } from '../../src/routes/api/v1/me/data-export/+server';
import { call } from '../harness/api';
import { expectDbError, makeUser, useDomain } from '../harness/domain';

const t = useDomain();

const registration = (overrides: Record<string, unknown> = {}) => ({
	email: 'nuevo@example.com',
	password: 'una-clave-larga-123',
	fullName: 'Nuevo Jugador',
	phone: '099123456',
	dateOfBirth: '1995-03-10',
	countryCode: 'uy',
	termsVersion: '2026-10',
	privacyVersion: '2026-10',
	...overrides
});

const purchase = (amount = '100.00') =>
	assertCanPurchase(t.db, { userId: t.buyer.id, currency: 'UYU', amount });

describe('registration (Django RegistrationTests)', () => {
	it('registers an adult with consent', async () => {
		const user = await makeUser(t.db, 'nuevo');
		const profile = await createPlayerProfile(t.db, user, registration());
		expect(profile).toMatchObject({
			countryCode: 'UY',
			termsVersionAccepted: '2026-10',
			kycStatus: 'unverified'
		});
		const [event] = await t.db
			.select()
			.from(auditEvents)
			.where(eq(auditEvents.action, 'account.registered'));
		expect(event.actorUserId).toBe(user.id);
	});

	it('rejects a minor', () => {
		const dob = new Date(Date.now() - 17 * 365 * 86_400_000).toISOString().slice(0, 10);
		expect(() => validateRegistration(registration({ dateOfBirth: dob }))).toThrow(/at least 18/);
	});

	it('rejects outdated terms', () => {
		expect(() => validateRegistration(registration({ termsVersion: '2025-01' }))).toThrow(
			/current terms/
		);
	});

	it('rejects a weak password', () => {
		expect(() => validateRegistration(registration({ password: 'corta' }))).toThrow(
			/10 characters/
		);
		expect(() => validateRegistration(registration({ password: 'nuevo-nuevo-nuevo' }))).toThrow(
			/similar/
		);
	});

	it('rejects a duplicate profile for the same user', async () => {
		await expect(createPlayerProfile(t.db, t.buyer, registration())).rejects.toThrow(
			/already exists/
		);
	});
});

describe('purchase gate (Django PurchaseGateTests)', () => {
	it('a verified adult can buy', async () => {
		await expect(purchase()).resolves.toBeTruthy();
	});

	it('without profile', async () => {
		await expect(
			assertCanPurchase(t.db, { userId: t.stranger.id, currency: 'UYU', amount: 1 })
		).rejects.toMatchObject({ code: 'profile_required' });
	});

	it('unverified identity', async () => {
		await t.db
			.update(playerProfiles)
			.set({ kycStatus: 'pending' })
			.where(eq(playerProfiles.userId, t.buyer.id));
		await expect(purchase()).rejects.toMatchObject({ code: 'kyc_required', status: 403 });
	});

	it('frozen account', async () => {
		await t.db
			.update(playerProfiles)
			.set({ accountStatus: 'frozen' })
			.where(eq(playerProfiles.userId, t.buyer.id));
		await expect(purchase()).rejects.toMatchObject({ code: 'account_restricted' });
	});

	it('outdated consent', async () => {
		await t.db
			.update(playerProfiles)
			.set({ termsVersionAccepted: '2025-01' })
			.where(eq(playerProfiles.userId, t.buyer.id));
		await expect(purchase()).rejects.toMatchObject({ code: 'consent_required' });
	});

	it('underage even if verified', async () => {
		const dob = new Date(Date.now() - 17 * 365 * 86_400_000).toISOString().slice(0, 10);
		await t.db
			.update(playerProfiles)
			.set({ dateOfBirth: dob })
			.where(eq(playerProfiles.userId, t.buyer.id));
		await expect(purchase()).rejects.toMatchObject({ code: 'underage' });
	});

	it('self-excluded', async () => {
		await selfExclude(t.db, { user: t.buyer, days: 30 });
		await expect(purchase()).rejects.toMatchObject({ code: 'self_excluded' });
	});

	it('spending limit over the rolling window', async () => {
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: '250' });
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['01', '02']);
		await expect(purchase('100.00')).rejects.toMatchObject({ code: 'spending_limit' });
		await expect(purchase('50.00')).resolves.toBeTruthy();
	});

	it('checks run in Django order: profile, account, consent, KYC, age, exclusion, limits', async () => {
		await t.db
			.update(playerProfiles)
			.set({ accountStatus: 'frozen', kycStatus: 'pending' })
			.where(eq(playerProfiles.userId, t.buyer.id));
		await expect(purchase()).rejects.toMatchObject({ code: 'account_restricted' });
	});
});

describe('spending limits (Django SpendingLimitTests)', () => {
	it('lowering is immediate', async () => {
		await setSpendingLimit(t.db, {
			user: t.buyer,
			period: 'week',
			currency: 'UYU',
			amount: '1000'
		});
		const limit = await setSpendingLimit(t.db, {
			user: t.buyer,
			period: 'week',
			currency: 'UYU',
			amount: '500'
		});
		expect(limit.effectiveFrom.getTime()).toBeLessThanOrEqual(Date.now());
		expect((await effectiveLimits(t.db, t.buyer.id, 'UYU')).week?.toFixed(2)).toBe('500.00');
	});

	it('raising waits for the cooling-off delay', async () => {
		await setSpendingLimit(t.db, { user: t.buyer, period: 'week', currency: 'UYU', amount: '500' });
		const raised = await setSpendingLimit(t.db, {
			user: t.buyer,
			period: 'week',
			currency: 'UYU',
			amount: '900'
		});
		expect(raised.effectiveFrom.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
		expect((await effectiveLimits(t.db, t.buyer.id, 'UYU')).week?.toFixed(2)).toBe('500.00');
		expect(
			(await effectiveLimits(t.db, t.buyer.id, 'UYU', addDays(new Date(), 2))).week?.toFixed(2)
		).toBe('900.00');
	});

	it('removing also waits', async () => {
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: '500' });
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: null });
		expect((await effectiveLimits(t.db, t.buyer.id, 'UYU')).day?.toFixed(2)).toBe('500.00');
		expect(
			(await effectiveLimits(t.db, t.buyer.id, 'UYU', addDays(new Date(), 2))).day
		).toBeUndefined();
	});

	it('a pending increase is cancelled by a newer decrease', async () => {
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: '500' });
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: '900' });
		await setSpendingLimit(t.db, { user: t.buyer, period: 'day', currency: 'UYU', amount: '300' });
		const superseded = await t.db
			.select()
			.from(spendingLimits)
			.where(sql`${spendingLimits.supersededAt} is not null`);
		expect(superseded).toHaveLength(1);
		expect(
			(await effectiveLimits(t.db, t.buyer.id, 'UYU', addDays(new Date(), 2))).day?.toFixed(2)
		).toBe('300.00');
	});

	it('API', async () => {
		const res = await call(myLimits, {
			db: t.db,
			user: t.buyer,
			body: { period: 'month', currency: 'UYU', amount: '2000' }
		});
		expect(res.status).toBe(201);
		expect(res.json.amount).toBe('2000.00');
		const anonymous = await call(myLimits, { db: t.db, body: { period: 'month', amount: '1' } });
		expect(anonymous.status).toBe(401);
	});
});

describe('self-exclusion (Django SelfExclusionTests)', () => {
	it('enforces the minimum period', async () => {
		await expect(selfExclude(t.db, { user: t.buyer, days: 7 })).rejects.toThrow(
			/minimum exclusion is 30/
		);
	});

	it('can be permanent', async () => {
		const exclusion = await selfExclude(t.db, { user: t.buyer, days: null });
		expect(exclusion.endsAt).toBeNull();
		expect(await activeSelfExclusion(t.db, t.buyer.id)).toBeTruthy();
	});

	it('cannot be shortened', async () => {
		await selfExclude(t.db, { user: t.buyer, days: 90 });
		await expect(selfExclude(t.db, { user: t.buyer, days: 30 })).rejects.toThrow(
			/longer self-exclusion/
		);
	});

	it('can be extended', async () => {
		await selfExclude(t.db, { user: t.buyer, days: 30 });
		await expect(selfExclude(t.db, { user: t.buyer, days: 60 })).resolves.toBeTruthy();
	});

	it('cancels unpaid orders and releases their numbers', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		const { order } = await t.sell(raffle, t.buyer, ['10'], 'pending_payment', 'pending_payment');
		await selfExclude(t.db, { user: t.buyer, days: 30 });
		const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(row.status).toBe('cancelled');
		expect(await t.db.select().from(tickets).where(eq(tickets.orderId, order.id))).toHaveLength(0);
	});

	it('is immutable', async () => {
		const exclusion = await selfExclude(t.db, { user: t.buyer, days: 30 });
		await expectDbError(
			t.db
				.update(selfExclusions)
				.set({ endsAt: new Date() })
				.where(eq(selfExclusions.id, exclusion.id)),
			/immutable/
		);
	});
});

describe('KYC (Django KycTests)', () => {
	const submit = (user = t.stranger, dob = '1990-01-01') =>
		submitKyc(t.db, {
			user,
			dateOfBirth: dob,
			countryCode: 'UY',
			identityDocumentType: 'national_id',
			identityDocumentNumber: '4.123.456-7'
		});

	it('submit then approve', async () => {
		const profile = await submit();
		expect(profile.kycStatus).toBe('pending');
		const reviewed = await reviewKyc(t.db, {
			profileId: profile.id,
			reviewer: t.staff,
			approve: true
		});
		expect(reviewed).toMatchObject({ kycStatus: 'verified', kycReviewedBy: t.staff.id });
	});

	it('stores the document number encrypted at rest, with a blind index', async () => {
		await submit();
		const [raw] = await t.db.execute<{ n: string; h: string }>(
			sql`select identity_document_number as n, identity_document_hash as h from app.player_profiles where user_id = ${t.stranger.id}`
		);
		expect(raw.n).not.toContain('4.123.456-7');
		expect(raw.n).toMatch(/^v1\./);
		expect(raw.h).toHaveLength(64);
		expect((await findProfile(t.db, t.stranger.id))?.identityDocumentNumber).toBe('4.123.456-7');
	});

	it('a minor cannot submit', async () => {
		await expect(submit(t.stranger, '2015-01-01')).rejects.toThrow(/at least 18/);
	});

	it('rejection requires a reason', async () => {
		const profile = await submit();
		await expect(
			reviewKyc(t.db, { profileId: profile.id, reviewer: t.staff, approve: false })
		).rejects.toThrow(/reason is required/);
	});

	it('a rejected player can resubmit', async () => {
		const profile = await submit();
		await reviewKyc(t.db, {
			profileId: profile.id,
			reviewer: t.staff,
			approve: false,
			reason: 'Foto ilegible'
		});
		await expect(submit()).resolves.toMatchObject({ kycStatus: 'pending', kycRejectionReason: '' });
	});

	it('review requires staff (API)', async () => {
		const profile = await submit();
		const denied = await call(reviewEndpoint, {
			db: t.db,
			user: t.owner,
			params: { profileId: profile.id },
			body: { approve: true }
		});
		expect(denied.status).toBe(403);
		const ok = await call(reviewEndpoint, {
			db: t.db,
			user: t.staff,
			params: { profileId: profile.id },
			body: { approve: true }
		});
		expect(ok.status).toBe(200);
		expect(ok.json.kyc_status).toBe('verified');
	});

	it('staff endpoints require an MFA (aal2) session when enforced', async () => {
		const restore = overrideConfig({ mfaEnforced: true });
		try {
			const res = await call(pendingEndpoint, { db: t.db, user: t.staff, aal: 'aal1' });
			expect(res.status).toBe(403);
			expect(res.json.code).toBe('mfa_required');
			expect((await call(pendingEndpoint, { db: t.db, user: t.staff, aal: 'aal2' })).status).toBe(
				200
			);
		} finally {
			restore();
		}
	});

	it('you cannot review yourself', async () => {
		const profile = await submit(t.staff);
		await expect(
			reviewKyc(t.db, { profileId: profile.id, reviewer: t.staff, approve: true })
		).rejects.toThrow(/your own/);
	});

	it('compliance can freeze and reactivate an account, but not a closed one', async () => {
		const profile = (await findProfile(t.db, t.buyer.id))!;
		await setAccountStatus(t.db, {
			profileId: profile.id,
			actor: t.staff,
			status: 'frozen',
			reason: 'AML review'
		});
		await expect(purchase()).rejects.toMatchObject({ code: 'account_restricted' });
		await setAccountStatus(t.db, {
			profileId: profile.id,
			actor: t.staff,
			status: 'active',
			reason: 'cleared'
		});
		await requestErasure(t.db, { user: t.buyer, isStaff: false });
		await expect(
			setAccountStatus(t.db, {
				profileId: profile.id,
				actor: t.staff,
				status: 'active',
				reason: 'x'
			})
		).rejects.toThrow(/Closed accounts/);
	});
});

describe('data rights (Django DataRightsTests)', () => {
	it('the export includes orders and tickets', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['05', '06']);
		const data = await exportPersonalData(t.db, t.buyer);
		expect(data.orders).toHaveLength(1);
		expect(data.orders[0].tickets.sort()).toEqual(['05', '06']);
		const res = await call(exportEndpoint, { db: t.db, user: t.buyer });
		expect(res.status).toBe(200);
	});

	it('an erasure request closes the account at once', async () => {
		const profile = await requestErasure(t.db, { user: t.buyer, isStaff: false });
		expect(profile.accountStatus).toBe('closed');
		await expect(requestErasure(t.db, { user: t.buyer, isStaff: false })).rejects.toThrow(
			/already been requested/
		);
	});

	it('anonymisation waits for the financial retention period', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['05']);
		await requestErasure(t.db, { user: t.buyer, isStaff: false });
		expect(await anonymizeUser(t.db, { userId: t.buyer.id })).toBe(false);
		expect(
			await anonymizeUser(t.db, { userId: t.buyer.id, now: addDays(new Date(), 6 * 365) })
		).toBe(true);
		const profile = await findProfile(t.db, t.buyer.id);
		expect(profile).toMatchObject({ email: '', dateOfBirth: null, identityDocumentNumber: '' });
		const [order] = await t.db.select().from(orders).where(eq(orders.buyerId, t.buyer.id));
		expect(order.buyerEmailSnapshot).toBe('');
	});

	it('an account without purchases is anonymised at once', async () => {
		await requestErasure(t.db, { user: t.otherBuyer, isStaff: false });
		expect(await anonymizeUser(t.db, { userId: t.otherBuyer.id })).toBe(true);
	});

	it('operational data is redacted after retention', async () => {
		await recordEvent(t.db, {
			action: 'a.b',
			targetType: 't',
			meta: { ipAddress: '10.0.0.1', userAgent: 'ua' }
		});
		expect((await redactOperationalData(t.db)).auditEvents).toBe(0);
		expect((await redactOperationalData(t.db, addDays(new Date(), 91))).auditEvents).toBe(1);
		const [event] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, 'a.b'));
		expect(event.ipAddress).toBeNull();
	});

	it('staff cannot self-erase', async () => {
		await expect(requestErasure(t.db, { user: t.staff, isStaff: true })).rejects.toThrow(
			/administrator/
		);
	});
});

describe('profile API (Django ProfileApiTests)', () => {
	it('shows the current versions', async () => {
		const res = await call(myProfile, { db: t.db, user: t.buyer });
		expect(res.json).toMatchObject({
			has_current_consent: true,
			terms_version_accepted: '2026-10'
		});
	});

	it('records consent', async () => {
		await t.db
			.update(playerProfiles)
			.set({ termsVersionAccepted: '' })
			.where(eq(playerProfiles.userId, t.buyer.id));
		const profile = await recordConsent(t.db, {
			user: t.buyer,
			termsVersion: '2026-10',
			privacyVersion: '2026-10',
			marketingConsent: true
		});
		expect(profile).toMatchObject({ termsVersionAccepted: '2026-10', marketingConsent: true });
	});
});
