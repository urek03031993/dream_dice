/**
 * Player accounts: registration, consent, KYC, account status, responsible
 * gaming, the purchase gate and data subject rights (port of Django's
 * `accounts.application.services`). Authentication itself (passwords, sessions,
 * TOTP) is Supabase Auth's job; see `auth.ts`.
 */
import Decimal from 'decimal.js';
import { and, desc, eq, gt, gte, inArray, isNull, lt, lte, max, or, sql, sum } from 'drizzle-orm';
import { Conflict, NotFound, PermissionDenied, ValidationError } from '../../common/errors';
import { addDays, addHours, ageOn, localDate } from '../../common/time';
import { inTransaction, lockForUpdate, type Executor } from '../../db/tx';
import {
	auditEvents,
	complianceDocuments,
	orders,
	payments,
	playerProfiles,
	prizeFulfilments,
	raffles,
	selfExclusions,
	spendingLimits,
	tickets,
	type LimitPeriod,
	type PlayerProfile,
	type SelfExclusion,
	type SpendingLimit
} from '../../db/schema';
import { getConfig, getKeyring } from '../../runtime';
import { recordEvent } from '../audit/service';
import type { Actor, RequestMeta } from '../types';

export const LIMIT_WINDOWS_DAYS: Record<LimitPeriod, number> = { day: 1, week: 7, month: 30 };
const LIMIT_LABELS: Record<LimitPeriod, string> = {
	day: '24 hours',
	week: '7 days',
	month: '30 days'
};

function audit(
	executor: Executor,
	action: string,
	profile: Pick<PlayerProfile, 'id'>,
	actor: Actor | null,
	payload?: Record<string, unknown>,
	meta?: RequestMeta,
	actorType?: 'user' | 'system'
) {
	return recordEvent(executor, {
		action,
		targetType: 'player_profile',
		targetId: profile.id,
		actor,
		actorType,
		payload,
		meta
	});
}

export function assertAdult(dateOfBirth: string | null | undefined, field = 'date_of_birth') {
	const minimum = getConfig().minimumPlayerAge;
	const age = ageOn(dateOfBirth, localDate());
	if (age === null || age < minimum) {
		throw new ValidationError(`You must be at least ${minimum} years old.`, {
			[field]: 'underage'
		});
	}
}

export function assertCurrentVersions(termsVersion: string, privacyVersion: string) {
	const { legalTermsVersion, privacyPolicyVersion } = getConfig();
	if (termsVersion !== legalTermsVersion) {
		throw new ValidationError(`The current terms version is ${legalTermsVersion}.`, {
			terms_version: 'outdated'
		});
	}
	if (privacyVersion !== privacyPolicyVersion) {
		throw new ValidationError(`The current privacy policy version is ${privacyPolicyVersion}.`, {
			privacy_version: 'outdated'
		});
	}
}

export function hasCurrentConsent(profile: PlayerProfile): boolean {
	const { legalTermsVersion, privacyPolicyVersion } = getConfig();
	return (
		profile.termsVersionAccepted === legalTermsVersion &&
		profile.privacyVersionAccepted === privacyPolicyVersion
	);
}

/** Normalises a national ID or passport number for the blind index (digits and letters only). */
export function normalizeDocumentNumber(value: string): string {
	return value.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export function documentHash(value: string): string {
	return getKeyring().blindIndex(normalizeDocumentNumber(value));
}

// --- Profiles ------------------------------------------------------------------

export async function findProfile(executor: Executor, userId: string) {
	const [profile] = await executor
		.select()
		.from(playerProfiles)
		.where(eq(playerProfiles.userId, userId));
	return profile;
}

/** Returns the player's profile, creating an empty one on first use (Django's get_or_create). */
export async function getProfile(
	executor: Executor,
	user: Actor & { email?: string }
): Promise<PlayerProfile> {
	await executor
		.insert(playerProfiles)
		.values({ userId: user.id, email: user.email ?? '' })
		.onConflictDoNothing();
	return (await findProfile(executor, user.id))!;
}

async function lockProfile(tx: Executor, userId: string): Promise<PlayerProfile> {
	const [profile] = await tx
		.select()
		.from(playerProfiles)
		.where(eq(playerProfiles.userId, userId))
		.for('update');
	if (!profile) throw new NotFound('Player profile not found.');
	return profile;
}

// --- Registration and consent ------------------------------------------------------

export interface RegistrationInput {
	email: string;
	password: string;
	fullName: string;
	phone: string;
	dateOfBirth: string;
	countryCode: string;
	termsVersion: string;
	privacyVersion: string;
	marketingConsent?: boolean;
}

/** Checks done before the Supabase account is created. */
export function validateRegistration(input: RegistrationInput) {
	assertAdult(input.dateOfBirth);
	assertCurrentVersions(input.termsVersion, input.privacyVersion);
	if (input.password.length < 10) {
		throw new ValidationError('The password must have at least 10 characters.', {
			password: 'too_short'
		});
	}
	if (input.password.toLowerCase().includes(input.email.split('@')[0].toLowerCase())) {
		throw new ValidationError('The password is too similar to the email.', {
			password: 'too_similar'
		});
	}
}

/** Creates the profile right after Supabase created the auth user. */
export async function createPlayerProfile(
	executor: Executor,
	user: Actor & { email: string },
	input: Omit<RegistrationInput, 'password' | 'email'>,
	meta?: RequestMeta
): Promise<PlayerProfile> {
	validateRegistration({ ...input, email: user.email, password: 'x'.repeat(10) });
	return inTransaction(executor, async (tx) => {
		const now = new Date();
		const [existing] = await tx
			.select({ id: playerProfiles.id })
			.from(playerProfiles)
			.where(eq(playerProfiles.userId, user.id));
		if (existing) throw new Conflict('An account with that email already exists.');
		const marketing = input.marketingConsent ?? false;
		const [profile] = await tx
			.insert(playerProfiles)
			.values({
				userId: user.id,
				email: user.email,
				fullName: input.fullName.trim(),
				phone: input.phone.trim(),
				dateOfBirth: input.dateOfBirth,
				countryCode: input.countryCode.toUpperCase(),
				termsVersionAccepted: input.termsVersion,
				termsAcceptedAt: now,
				privacyVersionAccepted: input.privacyVersion,
				privacyAcceptedAt: now,
				marketingConsent: marketing,
				marketingConsentAt: marketing ? now : null
			})
			.returning();
		await audit(
			tx,
			'account.registered',
			profile,
			user,
			{
				terms_version: input.termsVersion,
				privacy_version: input.privacyVersion,
				marketing_consent: marketing
			},
			meta
		);
		return profile;
	});
}

export async function recordConsent(
	executor: Executor,
	input: { user: Actor; termsVersion: string; privacyVersion: string; marketingConsent: boolean }
): Promise<PlayerProfile> {
	assertCurrentVersions(input.termsVersion, input.privacyVersion);
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		const now = new Date();
		const changes: Partial<PlayerProfile> = {
			termsVersionAccepted: input.termsVersion,
			termsAcceptedAt: now,
			privacyVersionAccepted: input.privacyVersion,
			privacyAcceptedAt: now
		};
		if (input.marketingConsent !== profile.marketingConsent) {
			changes.marketingConsent = input.marketingConsent;
			changes.marketingConsentAt = now;
		}
		const [updated] = await tx
			.update(playerProfiles)
			.set(changes)
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, 'account.consent_recorded', profile, input.user, {
			terms_version: input.termsVersion,
			privacy_version: input.privacyVersion,
			marketing_consent: input.marketingConsent
		});
		return updated;
	});
}

export async function updateContactDetails(
	executor: Executor,
	input: { user: Actor; fullName?: string; phone?: string }
): Promise<PlayerProfile> {
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		const [updated] = await tx
			.update(playerProfiles)
			.set({
				fullName: input.fullName?.trim() ?? profile.fullName,
				phone: input.phone?.trim() ?? profile.phone
			})
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, 'account.contact_updated', profile, input.user);
		return updated;
	});
}

// --- KYC -----------------------------------------------------------------------

export interface KycSubmission {
	user: Actor;
	dateOfBirth: string;
	countryCode: string;
	identityDocumentType: 'national_id' | 'passport' | 'other';
	identityDocumentNumber: string;
	identityDocumentId?: string | null;
}

export async function submitKyc(executor: Executor, input: KycSubmission): Promise<PlayerProfile> {
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		if (profile.kycStatus === 'pending' || profile.kycStatus === 'verified') {
			throw new Conflict('Identity verification is already pending or complete.');
		}
		assertAdult(input.dateOfBirth);
		const number = input.identityDocumentNumber.trim();
		if (normalizeDocumentNumber(number).length < 5) {
			throw new ValidationError('Enter a valid document number.', {
				identity_document_number: 'invalid'
			});
		}

		if (input.identityDocumentId) {
			const [document] = await tx
				.select()
				.from(complianceDocuments)
				.where(
					and(
						eq(complianceDocuments.id, input.identityDocumentId),
						eq(complianceDocuments.documentType, 'identity_document'),
						eq(complianceDocuments.ownerUserId, input.user.id)
					)
				);
			if (!document) {
				throw new ValidationError('Identity document not found.', {
					identity_document_id: 'not_found'
				});
			}
		}

		const [updated] = await tx
			.update(playerProfiles)
			.set({
				dateOfBirth: input.dateOfBirth,
				countryCode: input.countryCode.toUpperCase(),
				identityDocumentType: input.identityDocumentType,
				identityDocumentNumber: number,
				identityDocumentHash: documentHash(number),
				identityDocumentId: input.identityDocumentId ?? null,
				kycStatus: 'pending',
				kycSubmittedAt: new Date(),
				kycRejectionReason: ''
			})
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, 'kyc.submitted', profile, input.user);
		return updated;
	});
}

export async function reviewKyc(
	executor: Executor,
	input: { profileId: string; reviewer: Actor; approve: boolean; reason?: string }
): Promise<PlayerProfile> {
	return inTransaction(executor, async (tx) => {
		const profile = await lockForUpdate(tx, playerProfiles, input.profileId);
		if (!profile) throw new ValidationError('Profile not found.', { profile_id: 'not_found' });
		if (profile.kycStatus !== 'pending') {
			throw new Conflict('There is no pending verification for this profile.');
		}
		if (profile.userId === input.reviewer.id) {
			throw new PermissionDenied('You cannot review your own identity verification.');
		}
		const reason = input.reason?.trim() ?? '';
		if (input.approve) {
			const age = ageOn(profile.dateOfBirth, localDate());
			if (age === null || age < getConfig().minimumPlayerAge) {
				throw new ValidationError('The player is under the minimum age; reject instead.');
			}
		} else if (!reason) {
			throw new ValidationError('A reason is required to reject.', { reason: 'required' });
		}
		const [updated] = await tx
			.update(playerProfiles)
			.set({
				kycStatus: input.approve ? 'verified' : 'rejected',
				kycReviewedAt: new Date(),
				kycReviewedBy: input.reviewer.id,
				kycRejectionReason: input.approve ? '' : reason
			})
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, input.approve ? 'kyc.approved' : 'kyc.rejected', profile, input.reviewer, {
			reason
		});
		return updated;
	});
}

export async function pendingKyc(executor: Executor) {
	return executor
		.select()
		.from(playerProfiles)
		.where(eq(playerProfiles.kycStatus, 'pending'))
		.orderBy(playerProfiles.kycSubmittedAt);
}

/** Compliance freezes or reactivates an account (e.g. during an AML review). */
export async function setAccountStatus(
	executor: Executor,
	input: { profileId: string; actor: Actor; status: 'active' | 'frozen'; reason: string }
): Promise<PlayerProfile> {
	if (input.status !== 'active' && input.status !== 'frozen') {
		throw new ValidationError('Only active or frozen can be set.', { status: 'invalid' });
	}
	if (!input.reason?.trim())
		throw new ValidationError('A reason is required.', { reason: 'required' });
	return inTransaction(executor, async (tx) => {
		const profile = await lockForUpdate(tx, playerProfiles, input.profileId);
		if (!profile) throw new NotFound('Profile not found.');
		if (profile.accountStatus === 'closed') {
			throw new Conflict('Closed accounts cannot be reactivated.');
		}
		const [updated] = await tx
			.update(playerProfiles)
			.set({ accountStatus: input.status, statusReason: input.reason.trim() })
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, `account.${input.status}`, profile, input.actor, { reason: input.reason });
		return updated;
	});
}

// --- Responsible gaming ----------------------------------------------------------

export async function effectiveLimits(
	executor: Executor,
	userId: string,
	currency: string,
	at = new Date()
): Promise<Partial<Record<LimitPeriod, Decimal>>> {
	const result: Partial<Record<LimitPeriod, Decimal>> = {};
	for (const period of Object.keys(LIMIT_WINDOWS_DAYS) as LimitPeriod[]) {
		const [row] = await executor
			.select()
			.from(spendingLimits)
			.where(
				and(
					eq(spendingLimits.userId, userId),
					eq(spendingLimits.currency, currency),
					eq(spendingLimits.period, period),
					lte(spendingLimits.effectiveFrom, at),
					isNull(spendingLimits.supersededAt)
				)
			)
			.orderBy(desc(spendingLimits.effectiveFrom), desc(spendingLimits.createdAt))
			.limit(1);
		if (row?.amount) result[period] = new Decimal(row.amount);
	}
	return result;
}

/** Lowering a limit applies at once; raising or removing it waits a cooling-off delay. */
export async function setSpendingLimit(
	executor: Executor,
	input: { user: Actor; period: LimitPeriod; currency: string; amount: Decimal.Value | null }
): Promise<SpendingLimit> {
	const currency = input.currency.toUpperCase();
	const amount = input.amount === null ? null : new Decimal(input.amount);
	if (amount !== null && (amount.lte(0) || amount.decimalPlaces() > 2)) {
		throw new ValidationError('The limit must be a positive amount.', { amount: 'invalid' });
	}
	if (!(input.period in LIMIT_WINDOWS_DAYS)) {
		throw new ValidationError('Unknown limit period.', { period: 'invalid' });
	}
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		const now = new Date();
		const current = (await effectiveLimits(tx, input.user.id, currency, now))[input.period];
		const tightening = amount !== null && (current === undefined || amount.lte(current));
		const effectiveFrom = tightening
			? now
			: addHours(now, getConfig().spendingLimitIncreaseDelayHours);
		// Any pending (future) change is superseded by the newer one.
		await tx
			.update(spendingLimits)
			.set({ supersededAt: now })
			.where(
				and(
					eq(spendingLimits.userId, input.user.id),
					eq(spendingLimits.currency, currency),
					eq(spendingLimits.period, input.period),
					gt(spendingLimits.effectiveFrom, now),
					isNull(spendingLimits.supersededAt)
				)
			);
		const [limit] = await tx
			.insert(spendingLimits)
			.values({
				userId: input.user.id,
				period: input.period,
				currency,
				amount: amount?.toFixed(2) ?? null,
				effectiveFrom
			})
			.returning();
		await audit(tx, 'player.spending_limit_set', profile, input.user, {
			period: input.period,
			currency,
			amount: amount?.toFixed(2) ?? null,
			effective_from: effectiveFrom.toISOString()
		});
		return limit;
	});
}

export async function listSpendingLimits(executor: Executor, userId: string) {
	return executor
		.select()
		.from(spendingLimits)
		.where(eq(spendingLimits.userId, userId))
		.orderBy(desc(spendingLimits.effectiveFrom));
}

export async function activeSelfExclusion(
	executor: Executor,
	userId: string,
	now = new Date()
): Promise<SelfExclusion | undefined> {
	const [row] = await executor
		.select()
		.from(selfExclusions)
		.where(
			and(
				eq(selfExclusions.userId, userId),
				lte(selfExclusions.startsAt, now),
				or(isNull(selfExclusions.endsAt), gt(selfExclusions.endsAt, now))
			)
		)
		.orderBy(desc(selfExclusions.startsAt))
		.limit(1);
	return row;
}

/** `days = null` excludes permanently. An exclusion can never be shortened. */
export async function selfExclude(
	executor: Executor,
	input: { user: Actor; days: number | null; reason?: string }
): Promise<SelfExclusion> {
	const minimum = getConfig().minSelfExclusionDays;
	if (input.days !== null && (!Number.isInteger(input.days) || input.days < minimum)) {
		throw new ValidationError(`The minimum exclusion is ${minimum} days.`, { days: 'too_short' });
	}
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		const now = new Date();
		const current = await activeSelfExclusion(tx, input.user.id, now);
		const endsAt = input.days === null ? null : addDays(now, input.days);
		if (current && (current.endsAt === null || (endsAt !== null && endsAt <= current.endsAt))) {
			throw new Conflict('You already have a longer self-exclusion in force.');
		}
		const [exclusion] = await tx
			.insert(selfExclusions)
			.values({
				userId: input.user.id,
				startsAt: now,
				endsAt,
				reason: (input.reason ?? '').slice(0, 255)
			})
			.returning();

		// Unpaid orders are cancelled so nothing can be bought during the exclusion.
		const pending = await tx
			.select({ id: orders.id })
			.from(orders)
			.where(and(eq(orders.buyerId, input.user.id), eq(orders.status, 'pending_payment')))
			.for('update');
		const ids = pending.map((order) => order.id);
		if (ids.length > 0) {
			await tx
				.delete(tickets)
				.where(and(inArray(tickets.orderId, ids), eq(tickets.status, 'pending_payment')));
			await tx
				.update(payments)
				.set({ status: 'cancelled' })
				.where(
					and(inArray(payments.orderId, ids), inArray(payments.status, ['created', 'pending']))
				);
			await tx
				.update(orders)
				.set({ status: 'cancelled', cancelledAt: now })
				.where(inArray(orders.id, ids));
		}
		await audit(tx, 'player.self_excluded', profile, input.user, {
			ends_at: endsAt?.toISOString() ?? null,
			cancelled_orders: ids.length
		});
		return exclusion;
	});
}

export async function listSelfExclusions(executor: Executor, userId: string) {
	return executor
		.select()
		.from(selfExclusions)
		.where(eq(selfExclusions.userId, userId))
		.orderBy(desc(selfExclusions.startsAt));
}

// --- Purchase gate ----------------------------------------------------------------

/** Every gate a buyer must pass before an order is created, in Django's order. */
export async function assertCanPurchase(
	executor: Executor,
	input: { userId: string; currency: string; amount: Decimal.Value }
): Promise<PlayerProfile> {
	const config = getConfig();
	const profile = await findProfile(executor, input.userId);
	if (!profile) {
		throw new PermissionDenied('Complete your player profile before buying.', 'profile_required');
	}
	if (profile.accountStatus !== 'active') {
		throw new PermissionDenied('Your account cannot make purchases.', 'account_restricted');
	}
	if (!hasCurrentConsent(profile)) {
		throw new PermissionDenied(
			'Accept the current terms and privacy policy before buying.',
			'consent_required'
		);
	}
	if (config.kycRequiredForPurchase && profile.kycStatus !== 'verified') {
		throw new PermissionDenied('Your identity must be verified before buying.', 'kyc_required');
	}
	const age = ageOn(profile.dateOfBirth, localDate());
	if (age === null || age < config.minimumPlayerAge) {
		throw new PermissionDenied('You do not meet the minimum age.', 'underage');
	}
	if (await activeSelfExclusion(executor, input.userId)) {
		throw new PermissionDenied('You are self-excluded.', 'self_excluded');
	}

	const now = new Date();
	const amount = new Decimal(input.amount);
	const limits = await effectiveLimits(executor, input.userId, input.currency, now);
	for (const [period, limit] of Object.entries(limits) as [LimitPeriod, Decimal][]) {
		const [row] = await executor
			.select({ total: sum(orders.totalAmount) })
			.from(orders)
			.where(
				and(
					eq(orders.buyerId, input.userId),
					eq(orders.currency, input.currency),
					inArray(orders.status, ['pending_payment', 'paid']),
					gte(orders.createdAt, addDays(now, -LIMIT_WINDOWS_DAYS[period]))
				)
			);
		const spent = new Decimal(row?.total ?? 0);
		if (spent.plus(amount).gt(limit)) {
			throw new PermissionDenied(
				`This purchase exceeds your ${LIMIT_LABELS[period]} spending limit of ${limit.toFixed(2)} ${input.currency}.`,
				'spending_limit'
			);
		}
	}
	return profile;
}

// --- Data subject rights ----------------------------------------------------------

export async function exportPersonalData(executor: Executor, user: Actor & { email?: string }) {
	const profile = await getProfile(executor, user);
	const orderRows = await executor
		.select({ order: orders, raffleSlug: raffles.publicSlug })
		.from(orders)
		.innerJoin(raffles, eq(raffles.id, orders.raffleId))
		.where(eq(orders.buyerId, user.id));
	const ticketRows = orderRows.length
		? await executor
				.select({ orderId: tickets.orderId, number: tickets.number })
				.from(tickets)
				.where(
					inArray(
						tickets.orderId,
						orderRows.map((row) => row.order.id)
					)
				)
		: [];
	const fulfilments = await executor
		.select()
		.from(prizeFulfilments)
		.where(eq(prizeFulfilments.claimantId, user.id));
	return {
		account: { id: user.id, email: user.email ?? profile.email },
		profile: {
			full_name: profile.fullName,
			phone: profile.phone,
			date_of_birth: profile.dateOfBirth,
			country_code: profile.countryCode,
			account_status: profile.accountStatus,
			kyc_status: profile.kycStatus,
			identity_document_type: profile.identityDocumentType,
			identity_document_number: profile.identityDocumentNumber,
			terms_version_accepted: profile.termsVersionAccepted,
			terms_accepted_at: profile.termsAcceptedAt,
			privacy_version_accepted: profile.privacyVersionAccepted,
			privacy_accepted_at: profile.privacyAcceptedAt,
			marketing_consent: profile.marketingConsent
		},
		orders: orderRows.map(({ order, raffleSlug }) => ({
			reference: order.publicReference,
			raffle: raffleSlug,
			status: order.status,
			currency: order.currency,
			total_amount: order.totalAmount,
			created_at: order.createdAt,
			tickets: ticketRows.filter((t) => t.orderId === order.id).map((t) => t.number)
		})),
		spending_limits: (await listSpendingLimits(executor, user.id)).map((limit) => ({
			period: limit.period,
			currency: limit.currency,
			amount: limit.amount,
			effective_from: limit.effectiveFrom
		})),
		self_exclusions: (await listSelfExclusions(executor, user.id)).map((e) => ({
			starts_at: e.startsAt,
			ends_at: e.endsAt
		})),
		prize_claims: fulfilments.map((f) => ({
			recipient_name: f.recipientName,
			delivery_address: f.deliveryAddress,
			contact_phone: f.contactPhone,
			delivery_country: f.deliveryCountry,
			status: f.status
		}))
	};
}

/**
 * Closes the account at once (the caller bans the Supabase user). Personal data
 * is anonymised by `ops:purge-personal-data` once the retention period of the
 * player's financial records has ended.
 */
export async function requestErasure(
	executor: Executor,
	input: { user: Actor; isStaff: boolean }
): Promise<PlayerProfile> {
	if (input.isStaff) {
		throw new PermissionDenied('Staff accounts are closed by an administrator.');
	}
	return inTransaction(executor, async (tx) => {
		await getProfile(tx, input.user);
		const profile = await lockProfile(tx, input.user.id);
		if (profile.erasureRequestedAt) throw new Conflict('Erasure has already been requested.');
		const [updated] = await tx
			.update(playerProfiles)
			.set({
				erasureRequestedAt: new Date(),
				accountStatus: 'closed',
				statusReason: "Closed at the player's request."
			})
			.where(eq(playerProfiles.id, profile.id))
			.returning();
		await audit(tx, 'account.erasure_requested', profile, input.user);
		return updated;
	});
}

export function retentionCutoff(now = new Date()): Date {
	return addDays(now, -getConfig().financialRecordRetentionDays);
}

/**
 * Scrubs PII once the financial records no longer need to be kept. Returns
 * false while they do. The caller anonymises the Supabase user afterwards.
 */
export async function anonymizeUser(
	executor: Executor,
	input: { userId: string; now?: Date }
): Promise<boolean> {
	const now = input.now ?? new Date();
	return inTransaction(executor, async (tx) => {
		const profile = await lockProfile(tx, input.userId);
		if (profile.anonymizedAt || !profile.erasureRequestedAt) return false;
		const [last] = await tx
			.select({ last: max(orders.createdAt) })
			.from(orders)
			.where(eq(orders.buyerId, input.userId));
		if (last?.last && last.last > retentionCutoff(now)) return false;

		await tx
			.update(playerProfiles)
			.set({
				email: '',
				fullName: '',
				phone: '',
				dateOfBirth: null,
				countryCode: 'ZZ',
				identityDocumentType: null,
				identityDocumentNumber: '',
				identityDocumentHash: null,
				identityDocumentId: null,
				anonymizedAt: now
			})
			.where(eq(playerProfiles.id, profile.id));
		await tx
			.update(orders)
			.set({
				buyerEmailSnapshot: '',
				buyerFullNameSnapshot: '',
				buyerCountryCodeSnapshot: '',
				metadata: {}
			})
			.where(eq(orders.buyerId, input.userId));
		await tx
			.update(prizeFulfilments)
			.set({ recipientName: '', deliveryAddress: '', contactPhone: '' })
			.where(eq(prizeFulfilments.claimantId, input.userId));
		// IP and user agent are outside the audit hash, so redacting them keeps the chain valid.
		await tx
			.update(auditEvents)
			.set({ ipAddress: null, userAgent: '' })
			.where(
				and(
					eq(auditEvents.actorUserId, input.userId),
					or(sql`${auditEvents.ipAddress} is not null`, sql`${auditEvents.userAgent} <> ''`)
				)
			);
		await audit(tx, 'account.anonymized', profile, null, {}, undefined, 'system');
		return true;
	});
}

/** Profiles whose erasure was requested and are not anonymised yet. */
export async function erasureCandidates(executor: Executor) {
	return executor
		.select({ userId: playerProfiles.userId })
		.from(playerProfiles)
		.where(
			and(
				sql`${playerProfiles.erasureRequestedAt} is not null`,
				isNull(playerProfiles.anonymizedAt)
			)
		);
}

/** Drops IP addresses, user agents and order metadata older than the retention period. */
export async function redactOperationalData(
	executor: Executor,
	now = new Date()
): Promise<{ orders: number; auditEvents: number }> {
	const cutoff = addDays(now, -getConfig().operationalDataRetentionDays);
	const orderRows = await executor
		.update(orders)
		.set({ metadata: {} })
		.where(and(lt(orders.createdAt, cutoff), sql`${orders.metadata} <> '{}'::jsonb`))
		.returning({ id: orders.id });
	const eventRows = await executor
		.update(auditEvents)
		.set({ ipAddress: null, userAgent: '' })
		.where(
			and(
				lt(auditEvents.occurredAt, cutoff),
				or(sql`${auditEvents.ipAddress} is not null`, sql`${auditEvents.userAgent} <> ''`)
			)
		)
		.returning({ id: auditEvents.id });
	return { orders: orderRows.length, auditEvents: eventRows.length };
}
