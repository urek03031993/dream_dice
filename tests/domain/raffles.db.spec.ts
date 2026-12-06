/** Ports of Django's raffles tests: model rules, public API, create, publish, open and close sales. */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { drawRuleVersions, eligibilityManifests, tickets } from '../../src/lib/server/db/schema';
import {
	mayAcceptSales,
	theoreticalIssueAmount
} from '../../src/lib/server/domain/raffles/service';
import { loadVerifiedManifest } from '../../src/lib/server/domain/official-results/manifests';
import { GET as listPublic } from '../../src/routes/api/v1/public/raffles/+server';
import { GET as detailPublic } from '../../src/routes/api/v1/public/raffles/[slug]/+server';
import { POST as createRaffle } from '../../src/routes/api/v1/operator/raffles/+server';
import { POST as publish } from '../../src/routes/api/v1/operator/raffles/[id]/publish/+server';
import { POST as openSales } from '../../src/routes/api/v1/operator/raffles/[id]/open-sales/+server';
import { POST as closeSales } from '../../src/routes/api/v1/operator/raffles/[id]/close-sales/+server';
import { call } from '../harness/api';
import { expectDbError, useDomain, type User } from '../harness/domain';

const t = useDomain();
const day = 86_400_000;

describe('raffle model (Django RaffleModelTests)', () => {
	it('theoretical issue amount', async () => {
		const raffle = await t.makeRaffle();
		expect(theoreticalIssueAmount(raffle).toFixed(2)).toBe('10000.00');
	});

	it('accepts sales inside the window', async () => {
		expect(mayAcceptSales(await t.makeRaffle({ status: 'sales_open' }))).toBe(true);
	});

	it('rejects sales when not open', async () => {
		expect(mayAcceptSales(await t.makeRaffle({ status: 'published' }))).toBe(false);
	});

	it('rejects sales outside the window', async () => {
		const raffle = await t.makeRaffle({
			status: 'sales_open',
			salesOpenAt: new Date(Date.now() - 3 * day),
			salesCloseAt: new Date(Date.now() - day)
		});
		expect(mayAcceptSales(raffle)).toBe(false);
	});

	it('the database refuses a sales window that closes before it opens', async () => {
		await expectDbError(
			t.makeRaffle({ salesOpenAt: new Date(), salesCloseAt: new Date(Date.now() - day) }),
			/ck_raffle_sales_window_valid/
		);
	});
});

describe('public raffle API (Django PublicRaffleApiTests)', () => {
	it('lists only public statuses', async () => {
		await t.makeRaffle({ status: 'draft' });
		const open = await t.makeRaffle({ status: 'sales_open' });
		const res = await call(listPublic, { db: t.db });
		expect(res.json.map((r: { slug: string }) => r.slug)).toEqual([open.publicSlug]);
	});

	it('orders prizes by position', async () => {
		const raffle = await t.makeRaffle({ status: 'published', withPrize: false });
		await t.makePrize(raffle.id, 2);
		await t.makePrize(raffle.id, 1);
		const res = await call(listPublic, { db: t.db });
		expect(res.json[0].prizes.map((p: { position: number }) => p.position)).toEqual([1, 2]);
	});

	it('hides internal fields', async () => {
		await t.makeRaffle({ status: 'published' });
		const [raffle] = (await call(listPublic, { db: t.db })).json;
		expect(raffle).not.toHaveProperty('internal_reference');
		expect(raffle).not.toHaveProperty('operator_id');
	});

	it('detail includes legal fields and live availability', async () => {
		const raffle = await t.makeRaffle({
			status: 'sales_open',
			immutableConfigHash: 'a'.repeat(64)
		});
		await t.sell(raffle, t.buyer, ['07']);
		const res = await call(detailPublic, { db: t.db, params: { slug: raffle.publicSlug } });
		expect(res.json).toMatchObject({
			immutable_config_hash: 'a'.repeat(64),
			taken_numbers: ['07']
		});
		expect(res.json.draw_rule).toMatchObject({ source: 'Lotería Nacional' });
	});

	it('detail of a draft is not found', async () => {
		const raffle = await t.makeRaffle();
		expect(
			(await call(detailPublic, { db: t.db, params: { slug: raffle.publicSlug } })).status
		).toBe(404);
	});
});

describe('create raffle API (Django CreateRaffleApiTests)', () => {
	const payload = (overrides: Record<string, unknown> = {}) => ({
		operator_id: t.operator.id,
		beneficiary_id: t.beneficiary.id,
		public_slug: `nueva-${Math.random().toString(36).slice(2, 8)}`,
		public_name: 'Nueva rifa',
		public_description: 'Rifa benéfica de prueba.',
		currency: 'UYU',
		ticket_price: '100.00',
		total_ticket_capacity: 100,
		ticket_digits: 2,
		sales_open_at: new Date(Date.now() + day).toISOString(),
		sales_close_at: new Date(Date.now() + 5 * day).toISOString(),
		official_draw_at: new Date(Date.now() + 6 * day).toISOString(),
		allowed_delivery_countries: ['UY'],
		...overrides
	});
	const create = (user: User | null, body = payload()) =>
		call(createRaffle, { db: t.db, user, body });

	it('owner creates a draft', async () => {
		const res = await create(t.owner);
		expect(res.status).toBe(201);
		expect(res.json).toMatchObject({ status: 'draft', operatorId: t.operator.id });
		expect(res.json.internalReference).toMatch(/^RF-/);
	});

	it('a campaign operator can create', async () => {
		expect((await create(t.campaignOp)).status).toBe(201);
	});

	it('compliance cannot create', async () => {
		expect((await create(t.compliance)).status).toBe(403);
	});

	it('a non-member cannot create', async () => {
		expect((await create(t.stranger)).status).toBe(403);
	});

	it('anonymous is rejected', async () => {
		expect((await create(null)).status).toBe(401);
	});

	it('rejects closing before opening', async () => {
		const res = await create(
			t.owner,
			payload({ sales_close_at: new Date(Date.now() + 0.5 * day).toISOString() })
		);
		expect(res.status).toBe(400);
	});

	it('rejects a draw before sales close', async () => {
		const res = await create(
			t.owner,
			payload({ official_draw_at: new Date(Date.now() + 2 * day).toISOString() })
		);
		expect(res.status).toBe(400);
	});

	it('rejects a non-operator organisation', async () => {
		expect((await create(t.owner, payload({ operator_id: t.beneficiary.id }))).status).toBe(400);
	});

	it('rejects a non-beneficiary', async () => {
		expect((await create(t.owner, payload({ beneficiary_id: t.operator.id }))).status).toBe(400);
	});

	it('rejects a duplicate slug', async () => {
		const body = payload();
		await create(t.owner, body);
		expect((await create(t.owner, body)).status).toBe(409);
	});

	it('rejects too few digits for the capacity', async () => {
		expect(
			(await create(t.owner, payload({ total_ticket_capacity: 1000, ticket_digits: 2 }))).status
		).toBe(400);
	});

	it('rejects a non-positive price', async () => {
		expect((await create(t.owner, payload({ ticket_price: '0' }))).status).toBe(400);
	});
});

describe('publish raffle API (Django PublishRaffleApiTests)', () => {
	async function setup() {
		const raffle = await t.makeRaffle();
		const [rule] = await t.db
			.select()
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.raffleId, raffle.id));
		const terms = await t.makeDoc('terms_and_conditions');
		const authorization = await t.makeDoc('authorization');
		const prize = (
			await t.db.query.prizes.findMany({ where: (p, { eq }) => eq(p.raffleId, raffle.id) })
		)[0];
		const body = {
			legal_terms_document_id: terms.id,
			regulatory_document_id: authorization.id,
			draw_rule_id: rule.id,
			prize_ids: [prize.id]
		};
		return { raffle, rule, terms, authorization, prize, body };
	}
	const post = (user: User, raffleId: string, body: unknown) =>
		call(publish, { db: t.db, user, params: { id: raffleId }, body });

	it('compliance publishes: rule active, config hash frozen', async () => {
		const { raffle, body, rule } = await setup();
		const res = await post(t.compliance, raffle.id, body);
		expect(res.status).toBe(200);
		expect(res.json.status).toBe('published');
		expect(res.json.immutableConfigHash).toHaveLength(64);
		const [active] = await t.db
			.select()
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.id, rule.id));
		expect(active.isActive).toBe(true);
	});

	it('the owner publishes', async () => {
		const { raffle, body } = await setup();
		expect((await post(t.owner, raffle.id, body)).status).toBe(200);
	});

	it('a campaign operator cannot publish', async () => {
		const { raffle, body } = await setup();
		expect((await post(t.campaignOp, raffle.id, body)).status).toBe(403);
	});

	it('a stranger cannot publish', async () => {
		const { raffle, body } = await setup();
		expect((await post(t.stranger, raffle.id, body)).status).toBe(403);
	});

	it('an unknown raffle is not found', async () => {
		const { body } = await setup();
		expect((await post(t.compliance, crypto.randomUUID(), body)).status).toBe(404);
	});

	it('cannot publish twice', async () => {
		const { raffle, body } = await setup();
		await post(t.compliance, raffle.id, body);
		expect((await post(t.compliance, raffle.id, body)).status).toBe(409);
	});

	it('rejects the wrong document type', async () => {
		const { raffle, body, authorization } = await setup();
		expect(
			(await post(t.compliance, raffle.id, { ...body, legal_terms_document_id: authorization.id }))
				.status
		).toBe(400);
	});

	it('rejects an expired document', async () => {
		const { raffle, body } = await setup();
		const expired = await t.makeDoc('authorization', { expiresAt: new Date(Date.now() - day) });
		expect(
			(await post(t.compliance, raffle.id, { ...body, regulatory_document_id: expired.id })).status
		).toBe(400);
	});

	it("rejects another raffle's rule", async () => {
		const { raffle, body } = await setup();
		const other = await t.makeRaffle();
		const [otherRule] = await t.db
			.select()
			.from(drawRuleVersions)
			.where(eq(drawRuleVersions.raffleId, other.id));
		expect(
			(await post(t.compliance, raffle.id, { ...body, draw_rule_id: otherRule.id })).status
		).toBe(400);
	});

	it('rejects a rule with another draw date', async () => {
		const { raffle, body } = await setup();
		const wrong = await t.makeRule(raffle, {
			version: 2,
			scheduledDrawAt: new Date(Date.now() + 9 * day)
		});
		expect((await post(t.compliance, raffle.id, { ...body, draw_rule_id: wrong.id })).status).toBe(
			400
		);
	});

	it("rejects another raffle's prize", async () => {
		const { raffle, body } = await setup();
		const other = await t.makeRaffle();
		const prize = await t.makePrize(other.id, 2);
		expect((await post(t.compliance, raffle.id, { ...body, prize_ids: [prize.id] })).status).toBe(
			400
		);
	});

	it('requires at least one prize', async () => {
		const { raffle, body } = await setup();
		expect((await post(t.compliance, raffle.id, { ...body, prize_ids: [] })).status).toBe(400);
	});

	it('a published draw rule is frozen in the database', async () => {
		const { raffle, body, rule } = await setup();
		await post(t.compliance, raffle.id, body);
		await expectDbError(
			t.db
				.update(drawRuleVersions)
				.set({ drawIdentifier: 'changed' })
				.where(eq(drawRuleVersions.id, rule.id)),
			/frozen/
		);
	});
});

describe('open sales API (Django OpenRaffleSalesApiTests)', () => {
	const open = (user: User, raffleId: string) =>
		call(openSales, { db: t.db, user, params: { id: raffleId }, body: {} });

	it('opens a published raffle', async () => {
		const raffle = await t.makeRaffle({ status: 'published' });
		const res = await open(t.compliance, raffle.id);
		expect(res.json.status).toBe('sales_open');
	});

	it('moves a future opening to now', async () => {
		const raffle = await t.makeRaffle({
			status: 'published',
			salesOpenAt: new Date(Date.now() + 0.5 * day)
		});
		const res = await open(t.compliance, raffle.id);
		expect(new Date(res.json.salesOpenAt).getTime()).toBeLessThanOrEqual(Date.now());
	});

	it('cannot open a draft', async () => {
		const raffle = await t.makeRaffle();
		expect((await open(t.compliance, raffle.id)).status).toBe(409);
	});

	it('cannot open after the window', async () => {
		const raffle = await t.makeRaffle({
			status: 'published',
			salesOpenAt: new Date(Date.now() - 3 * day),
			salesCloseAt: new Date(Date.now() - day)
		});
		expect((await open(t.compliance, raffle.id)).status).toBe(400);
	});

	it('a campaign operator cannot open', async () => {
		const raffle = await t.makeRaffle({ status: 'published' });
		expect((await open(t.campaignOp, raffle.id)).status).toBe(403);
	});
});

describe('close sales API (Django CloseRaffleSalesApiTests)', () => {
	const close = (user: User, raffleId: string) =>
		call(closeSales, { db: t.db, user, params: { id: raffleId }, body: {} });

	it('closes and generates a verifiable manifest', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['42', '07']);
		const res = await close(t.compliance, raffle.id);
		expect(res.json).toMatchObject({
			raffleStatus: 'awaiting_official_result',
			eligibleTicketCount: 2
		});
		const [manifest] = await t.db
			.select()
			.from(eligibilityManifests)
			.where(eq(eligibilityManifests.raffleId, raffle.id));
		expect(await loadVerifiedManifest(manifest)).toEqual(['07', '42']);
		const statuses = await t.db
			.select({ s: tickets.status })
			.from(tickets)
			.where(eq(tickets.raffleId, raffle.id));
		expect(statuses.every((row) => row.s === 'eligible')).toBe(true);
	});

	it('closes without sales', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		expect((await close(t.compliance, raffle.id)).json.eligibleTicketCount).toBe(0);
	});

	it('expires unpaid orders so their numbers do not enter the manifest', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['07']);
		await t.sell(raffle, t.otherBuyer, ['08'], 'pending_payment', 'pending_payment');
		const res = await close(t.compliance, raffle.id);
		expect(res.json).toMatchObject({ eligibleTicketCount: 1, expiredOrders: 1 });
	});

	it('requires open sales', async () => {
		const raffle = await t.makeRaffle({ status: 'published' });
		expect((await close(t.compliance, raffle.id)).status).toBe(409);
	});

	it('an auditor cannot close', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		expect((await close(t.auditor, raffle.id)).status).toBe(403);
	});

	it('the manifest is immutable and detects tampering', async () => {
		const raffle = await t.makeRaffle({ status: 'sales_open' });
		await t.sell(raffle, t.buyer, ['07']);
		await close(t.compliance, raffle.id);
		const [manifest] = await t.db
			.select()
			.from(eligibilityManifests)
			.where(eq(eligibilityManifests.raffleId, raffle.id));
		await expectDbError(
			t.db
				.update(eligibilityManifests)
				.set({ ticketCount: 9 })
				.where(eq(eligibilityManifests.id, manifest.id)),
			/immutable/
		);
		t.store.files.set(
			manifest.storageKey,
			new TextEncoder().encode('{"raffle_id":"x","tickets":["99"]}')
		);
		await expect(loadVerifiedManifest(manifest)).rejects.toThrow(/integrity check/);
	});
});
