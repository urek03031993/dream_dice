/**
 * The TypeScript `DomainTestCase`: fixed settings, an operator and a beneficiary,
 * one user per role, verified adult buyers, factories and lifecycle shortcuts
 * that drive a raffle through the real services.
 *
 * Usage in a `*.db.spec.ts`:
 *   const t = useDomain();
 *   it('...', async () => { const raffle = await t.makeRaffle({ status: 'sales_open' }); ... });
 */
import { randomBytes, randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import { parseConfig } from '../../src/lib/server/config';
import type { Db } from '../../src/lib/server/db/client';
import {
	complianceDocuments,
	drawRuleVersions,
	organizationMemberships,
	organizations,
	orders,
	playerProfiles,
	prizes,
	raffles,
	tickets,
	type DocumentType,
	type MembershipRole,
	type OrderStatus,
	type RaffleStatus,
	type TicketStatus,
	type Award,
	type ComplianceDocument,
	type DrawRuleVersion,
	type Order,
	type Organization,
	type Prize,
	type Raffle,
	type Ticket
} from '../../src/lib/server/db/schema';
import { closeRaffleSales } from '../../src/lib/server/domain/raffles/service';
import {
	calculateRaffleAward,
	ingestOfficialResult,
	reviewRaffleAward,
	validateOfficialResult
} from '../../src/lib/server/domain/official-results/service';
import { signSimulatedPayload } from '../../src/lib/server/domain/payments/providers';
import type { Actor } from '../../src/lib/server/domain/types';
import { setConfig } from '../../src/lib/server/runtime';
import { MemoryFileStore, setFileStore } from '../../src/lib/server/supabase/storage';
import { closeTestDb, getTestDb } from './db';

export const WEBHOOK_SECRET = 'test-webhook-secret';
/** 32 bytes, base64. */
export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');

export type User = Actor & { email: string };

let seq = 0;
const next = () => ++seq;

/** Fixed settings so tests never depend on `.env` (Django's override_settings). */
export function applyTestConfig(overrides: Record<string, string> = {}) {
	setConfig(
		parseConfig({
			APP_ENV: 'test',
			DATABASE_URL: 'postgresql://unused@localhost:5432/unused',
			FIELD_ENCRYPTION_KEYS: TEST_ENCRYPTION_KEY,
			MFA_ENFORCED: '0',
			PAYMENT_WEBHOOK_SECRETS: `simulated=${WEBHOOK_SECRET}`,
			KYC_REQUIRED_FOR_PURCHASE: '1',
			MINIMUM_PLAYER_AGE: '18',
			AML_THRESHOLDS_JSON: JSON.stringify({ UYU: { single: '100000', rolling_30d: '300000' } }),
			LEGAL_TERMS_VERSION: '2026-10',
			PRIVACY_POLICY_VERSION: '2026-10',
			CRON_SECRET: 'test-cron-secret-1234',
			...overrides
		})
	);
}

let authSchema: boolean | undefined;
let truncate: string | undefined;

async function hasAuthSchema(db: Db): Promise<boolean> {
	if (authSchema === undefined) {
		const [row] = await db.execute<{ exists: boolean }>(
			sql`select to_regclass('auth.users') is not null as exists`
		);
		authSchema = !!row?.exists;
	}
	return authSchema;
}

async function truncateStatement(): Promise<string> {
	if (!truncate) {
		const tables = await getTestDb().sql<{ name: string }[]>`
			select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'app'`;
		truncate = `truncate table ${tables.map((t) => t.name).join(', ')} restart identity cascade`;
	}
	return truncate;
}

/** Postgres errors arrive wrapped by Drizzle ("Failed query: ..."); match the database message. */
export async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
	const error = await promise.then(
		() => null,
		(e: unknown) => e as Error & { cause?: Error }
	);
	expect(error, 'expected the database to refuse the statement').not.toBeNull();
	expect(`${error?.message}\n${error?.cause?.message ?? ''}`).toMatch(pattern);
}

/** Creates a user: a row in auth.users on Supabase (FKs need it), just an id on plain Postgres. */
export async function makeUser(db: Db, name: string): Promise<User> {
	const id = randomUUID();
	const email = `${name}-${id.slice(0, 8)}@example.com`;
	if (await hasAuthSchema(db)) {
		await db.execute(
			sql`insert into auth.users (id, email, aud, role, instance_id)
				values (${id}, ${email}, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`
		);
	}
	return { id, email };
}

export async function makePlayer(
	db: Db,
	user: User,
	overrides: Partial<typeof playerProfiles.$inferInsert> = {}
) {
	const [profile] = await db
		.insert(playerProfiles)
		.values({
			userId: user.id,
			email: user.email,
			fullName: 'Ana Pérez',
			dateOfBirth: '1990-01-01',
			countryCode: 'UY',
			kycStatus: 'verified',
			termsVersionAccepted: '2026-10',
			privacyVersionAccepted: '2026-10',
			...overrides
		})
		.returning();
	return profile;
}

export function useDomain() {
	afterAll(async () => {
		// Leave Supabase Auth clean: the harness users only exist for the tests.
		if (await hasAuthSchema(ctx.db)) {
			await getTestDb().sql.unsafe(
				`${await truncateStatement()}; delete from auth.users where email like '%@example.com'`
			);
		}
		await closeTestDb();
	});
	const ctx = {
		db: undefined as unknown as Db,
		store: new MemoryFileStore(),
		owner: undefined as unknown as User,
		compliance: undefined as unknown as User,
		campaignOp: undefined as unknown as User,
		auditor: undefined as unknown as User,
		buyer: undefined as unknown as User,
		otherBuyer: undefined as unknown as User,
		stranger: undefined as unknown as User,
		staff: undefined as unknown as User,
		operator: undefined as unknown as typeof organizations.$inferSelect,
		beneficiary: undefined as unknown as typeof organizations.$inferSelect,

		async makeOrg(type: 'operator' | 'beneficiary' | 'logistics'): Promise<Organization> {
			const n = next();
			const [org] = await ctx.db
				.insert(organizations)
				.values({
					legalName: `Organization ${n}`,
					organizationType: type,
					status: 'active',
					legalAddress: 'Av. 18 de Julio 1234, Montevideo',
					contactEmail: `org${n}@example.com`
				})
				.returning();
			return org;
		},

		async member(user: User, role: MembershipRole, organizationId?: string): Promise<void> {
			await ctx.db
				.insert(organizationMemberships)
				.values({ organizationId: organizationId ?? ctx.operator.id, userId: user.id, role });
		},

		async makeDoc(
			documentType: DocumentType,
			extra: Partial<typeof complianceDocuments.$inferInsert> = {}
		): Promise<ComplianceDocument> {
			const n = next();
			const [doc] = await ctx.db
				.insert(complianceDocuments)
				.values({
					ownerOrganizationId: ctx.operator.id,
					documentType,
					filename: `document-${n}.pdf`,
					contentType: 'application/pdf',
					sizeBytes: 2048,
					storageKey: `compliance-documents/test/${randomUUID()}.pdf`,
					sha256: n.toString(16).padStart(64, '0'),
					...extra
				})
				.returning();
			return doc;
		},

		async makeRaffle(
			options: {
				status?: RaffleStatus;
				withPrize?: boolean;
				withRule?: boolean;
			} & Partial<typeof raffles.$inferInsert> = {}
		): Promise<Raffle> {
			const { status = 'draft', withPrize = true, withRule = true, ...extra } = options;
			const n = next();
			const now = Date.now();
			const [raffle] = await ctx.db
				.insert(raffles)
				.values({
					operatorId: ctx.operator.id,
					beneficiaryId: ctx.beneficiary.id,
					publicSlug: `raffle-${n}-${randomUUID().slice(0, 6)}`,
					publicName: `Raffle ${n}`,
					internalReference: `RF-TEST-${n}-${randomUUID().slice(0, 6)}`,
					publicDescription: 'Charity test raffle.',
					ticketPrice: '100.00',
					totalTicketCapacity: 100,
					ticketDigits: 2,
					salesOpenAt: new Date(now - 86_400_000),
					salesCloseAt: new Date(now + 86_400_000),
					officialDrawAt: new Date(Math.floor((now + 2 * 86_400_000) / 1000) * 1000),
					allowedDeliveryCountries: ['UY'],
					status,
					publishedAt: status === 'draft' ? null : new Date(now),
					...extra
				})
				.returning();
			if (withPrize) await ctx.makePrize(raffle.id);
			if (withRule) await ctx.makeRule(raffle, { isActive: status !== 'draft' });
			return raffle;
		},

		async makePrize(
			raffleId: string,
			position = 1,
			extra: Partial<typeof prizes.$inferInsert> = {}
		): Promise<Prize> {
			const [prize] = await ctx.db
				.insert(prizes)
				.values({
					raffleId,
					position,
					title: `Prize ${position}`,
					description: 'Test prize.',
					marketValueAmount: '5000.00',
					valuationDate: new Date().toISOString().slice(0, 10),
					ownerOrganizationId: ctx.operator.id,
					deliveryResponsibleId: ctx.operator.id,
					deliveryCountries: ['UY'],
					deliveryLocationDescription: 'Montevideo',
					deliveryDeadlineDays: 30,
					...extra
				})
				.returning();
			return prize;
		},

		async makeRule(
			raffle: typeof raffles.$inferSelect,
			extra: Partial<typeof drawRuleVersions.$inferInsert> = {}
		): Promise<DrawRuleVersion> {
			const n = next();
			const [rule] = await ctx.db
				.insert(drawRuleVersions)
				.values({
					raffleId: raffle.id,
					version: 1,
					officialSourceType: 'dnlq_lottery',
					officialSourceName: 'Lotería Nacional',
					officialSourceUrl: 'https://www.loteria.gub.uy',
					drawIdentifier: `draw-${n}`,
					scheduledDrawAt: raffle.officialDrawAt,
					sourceField: 'first_prize_number',
					matchingMethod: 'last_n_digits',
					ruleDefinition: { digits: raffle.ticketDigits },
					unsoldWinningNumberPolicy: "Redraw using the lottery's second prize.",
					ruleSha256: randomUUID().replace(/-/g, '').padEnd(64, '0'),
					isActive: false,
					...extra
				})
				.returning();
			return rule;
		},

		/** An order whose tickets are already in the given status (Django's `sell`). */
		async sell(
			raffle: typeof raffles.$inferSelect,
			buyer: User,
			numbers: string[],
			ticketStatus: TicketStatus = 'issued',
			orderStatus: OrderStatus = 'paid'
		): Promise<{ order: Order; tickets: Ticket[] }> {
			const n = next();
			const now = new Date();
			const amount = new Decimal(raffle.ticketPrice).times(numbers.length).toFixed(2);
			const [order] = await ctx.db
				.insert(orders)
				.values({
					raffleId: raffle.id,
					buyerId: buyer.id,
					publicReference: `ORD-TEST-${n}-${randomUUID().slice(0, 6).toUpperCase()}`,
					idempotencyKey: `test-idempotency-${n}-${randomUUID()}`,
					status: orderStatus,
					currency: raffle.currency,
					subtotalAmount: amount,
					totalAmount: amount,
					ticketCount: numbers.length,
					expiresAt: new Date(now.getTime() + 15 * 60_000),
					paidAt: orderStatus === 'paid' ? now : null,
					buyerEmailSnapshot: buyer.email
				})
				.returning();
			const sold = await ctx.db
				.insert(tickets)
				.values(
					numbers.map((number) => ({
						raffleId: raffle.id,
						number,
						normalizedNumber: number,
						status: ticketStatus,
						ownerId: buyer.id,
						orderId: order.id,
						issuedAt: ticketStatus === 'issued' ? now : null,
						publicVerificationCode: randomBytes(32).toString('base64url')
					}))
				)
				.returning();
			return { order, tickets: sold };
		},

		evidence(content = '<html>official result</html>'): {
			bytes: Uint8Array;
			filename: string;
			contentType: string;
		} {
			return {
				bytes: new TextEncoder().encode(content),
				filename: 'result.html',
				contentType: 'text/html'
			};
		},

		/** Raffle with sales closed and `numbers` eligible (owned by buyer). */
		async awaitingResult(
			numbers = ['07', '42'],
			extra: Partial<typeof raffles.$inferInsert> = {}
		): Promise<Raffle> {
			const raffle = await ctx.makeRaffle({ status: 'sales_open', ...extra });
			await ctx.sell(raffle, ctx.buyer, numbers);
			await closeRaffleSales(ctx.db, { actor: ctx.compliance, raffleId: raffle.id });
			return ctx.reload(raffle.id);
		},

		/** Result ingested by compliance and validated by owner. */
		async validatedResult(
			value = '1207',
			extra: Partial<typeof raffles.$inferInsert> = {}
		): Promise<Raffle> {
			const raffle = await ctx.awaitingResult(undefined, extra);
			await ingestOfficialResult(ctx.db, {
				actor: ctx.compliance,
				raffleId: raffle.id,
				sourceUrl: 'https://www.loteria.gub.uy/resultados',
				rawValue: value,
				evidence: ctx.evidence()
			});
			await validateOfficialResult(ctx.db, {
				actor: ctx.owner,
				raffleId: raffle.id,
				expectedNormalizedValue: value
			});
			return ctx.reload(raffle.id);
		},

		async calculatedAward(extra: Partial<typeof raffles.$inferInsert> = {}): Promise<Award> {
			const raffle = await ctx.validatedResult(undefined, extra);
			return calculateRaffleAward(ctx.db, { actor: ctx.compliance, raffleId: raffle.id });
		},

		/** Approved award; buyer's ticket 07 is the winner. */
		async announcedAward(extra: Partial<typeof raffles.$inferInsert> = {}): Promise<Award> {
			const award = await ctx.calculatedAward(extra);
			return reviewRaffleAward(ctx.db, {
				actor: ctx.auditor,
				raffleId: award.raffleId,
				awardId: award.id,
				approve: true
			});
		},

		async reload(raffleId: string): Promise<Raffle> {
			const [raffle] = await ctx.db.select().from(raffles).where(eq(raffles.id, raffleId));
			return raffle;
		},

		/** Runs `work` with triggers disabled (to simulate tampering that bypasses the app). */
		async tamper(work: (tx: Db) => Promise<unknown>): Promise<void> {
			await ctx.db.transaction(async (tx) => {
				await tx.execute(sql`set local session_replication_role = replica`);
				await work(tx as unknown as Db);
			});
		},

		webhookBody(
			type: string,
			checkoutId: string,
			eventId = 'evt_1',
			data: Record<string, string> = {}
		): string {
			return JSON.stringify({ id: eventId, type, data: { checkout_id: checkoutId, ...data } });
		},

		signedHeaders(
			rawBody: string,
			timestamp?: number,
			secret = WEBHOOK_SECRET
		): Record<string, string> {
			const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
			return { 'x-timestamp': ts, 'x-signature': signSimulatedPayload(secret, ts, rawBody) };
		}
	};

	beforeAll(() => {
		ctx.db = getTestDb().db;
	});

	beforeEach(async () => {
		applyTestConfig();
		ctx.store = new MemoryFileStore();
		setFileStore(ctx.store);
		// The whole world in one round trip: truncate + users + profiles + orgs + roles.
		// Values are generated here (UUIDs, fixed literals), never user input.
		const names = [
			'owner',
			'compliance',
			'campaign_op',
			'auditor',
			'buyer',
			'other_buyer',
			'stranger',
			'staff'
		];
		const users = names.map((name) => {
			const id = randomUUID();
			return { id, email: `${name}-${id.slice(0, 8)}@example.com` };
		});
		[
			ctx.owner,
			ctx.compliance,
			ctx.campaignOp,
			ctx.auditor,
			ctx.buyer,
			ctx.otherBuyer,
			ctx.stranger,
			ctx.staff
		] = users;
		const [operatorId, beneficiaryId] = [randomUUID(), randomUUID()];
		const n = next();
		const statements = [await truncateStatement()];
		if (await hasAuthSchema(ctx.db)) {
			statements.push(
				`insert into auth.users (id, email, aud, role, instance_id) values ${users
					.map(
						(u) =>
							`('${u.id}', '${u.email}', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`
					)
					.join(', ')}`
			);
		}
		const profile = (u: User, name: string) =>
			`('${u.id}', '${u.email}', '${name}', '1990-01-01', 'UY', 'verified', '2026-10', '2026-10')`;
		statements.push(
			`insert into app.player_profiles (user_id, email, full_name, date_of_birth, country_code, kyc_status, terms_version_accepted, privacy_version_accepted) values ${profile(ctx.buyer, 'Ana Pérez')}, ${profile(ctx.otherBuyer, 'Otro Comprador')}`,
			`insert into app.organizations (id, legal_name, organization_type, status, legal_address, contact_email) values
				('${operatorId}', 'Operator ${n}', 'operator', 'active', 'Av. 18 de Julio 1234, Montevideo', 'operator${n}@example.com'),
				('${beneficiaryId}', 'Beneficiary ${n}', 'beneficiary', 'active', 'Av. 18 de Julio 1234, Montevideo', 'beneficiary${n}@example.com')`,
			`insert into app.organization_memberships (organization_id, user_id, role) values
				('${operatorId}', '${ctx.owner.id}', 'owner'), ('${operatorId}', '${ctx.compliance.id}', 'compliance'),
				('${operatorId}', '${ctx.campaignOp.id}', 'campaign_operator'), ('${operatorId}', '${ctx.auditor.id}', 'auditor')`,
			`insert into app.staff_members (user_id, role) values ('${ctx.staff.id}', 'admin')`
		);
		await getTestDb().sql.unsafe(statements.join(';\n'));
		const rows = await ctx.db.select().from(organizations);
		ctx.operator = rows.find((o: Organization) => o.id === operatorId)!;
		ctx.beneficiary = rows.find((o: Organization) => o.id === beneficiaryId)!;
	});

	return ctx;
}
