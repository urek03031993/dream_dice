/** Ports of Django's common, audit and ledger tests, plus the database-level invariants. */
import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditChainHead, auditEvents, ledgerEntries } from '../../src/lib/server/db/schema';
import {
	computeEventHash,
	payloadHash,
	recordEvent,
	verifyAuditChain
} from '../../src/lib/server/domain/audit/service';
import {
	postTransaction,
	UnbalancedTransaction,
	unbalancedTransactions,
	type Posting
} from '../../src/lib/server/domain/ledger/service';
import { canonicalJson, sha256Hex } from '../../src/lib/server/common/hashing';
import { expectDbError, useDomain } from '../harness/domain';

const t = useDomain();

const postings = (debit = '10.00', credit = '10.00'): Posting[] => [
	{ direction: 'debit', accountCode: 'cash_clearing', amount: debit },
	{ direction: 'credit', accountCode: 'sales_holding', amount: credit }
];

describe('immutable records (Django ImmutableUUIDModelTests)', () => {
	it('assigns a v4 UUID primary key', async () => {
		const event = await recordEvent(t.db, { action: 'test.created', targetType: 'test' });
		expect(event.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
		);
	});

	it('cannot be updated', async () => {
		const event = await recordEvent(t.db, { action: 'test.created', targetType: 'test' });
		await expectDbError(
			t.db.update(auditEvents).set({ action: 'test.tampered' }).where(eq(auditEvents.id, event.id)),
			/immutable/
		);
		const [row] = await t.db.select().from(auditEvents).where(eq(auditEvents.id, event.id));
		expect(row.action).toBe('test.created');
	});

	it('cannot be deleted', async () => {
		const event = await recordEvent(t.db, { action: 'test.created', targetType: 'test' });
		await expectDbError(
			t.db.delete(auditEvents).where(eq(auditEvents.id, event.id)),
			/cannot be deleted/
		);
	});

	it('only allows redacting IP and user agent', async () => {
		const event = await recordEvent(t.db, {
			action: 'a.b',
			targetType: 't',
			meta: { ipAddress: '10.0.0.1', userAgent: 'ua' }
		});
		await t.db
			.update(auditEvents)
			.set({ ipAddress: null, userAgent: '' })
			.where(eq(auditEvents.id, event.id));
		await expectDbError(
			t.db.update(auditEvents).set({ ipAddress: '10.0.0.2' }).where(eq(auditEvents.id, event.id)),
			/immutable/
		);
	});

	it('the chain head only advances to the next recorded event', async () => {
		await recordEvent(t.db, { action: 'a.first', targetType: 't' });
		await expectDbError(
			t.db.update(auditChainHead).set({ sequence: 99 }).where(eq(auditChainHead.id, 1)),
			/can only advance/
		);
	});
});

describe('recordEvent (Django RecordEventTests)', () => {
	it('first event has no previous hash', async () => {
		const event = await recordEvent(t.db, { action: 'a.first', targetType: 'test' });
		expect(event.previousEventHash).toBe('');
		expect(event.eventHash).toHaveLength(64);
		expect(event.sequence).toBe(1);
	});

	it('events are chained', async () => {
		const first = await recordEvent(t.db, { action: 'a.first', targetType: 'test' });
		const second = await recordEvent(t.db, { action: 'a.second', targetType: 'test' });
		expect(second.previousEventHash).toBe(first.eventHash);
		expect(second.eventHash).not.toBe(first.eventHash);
	});

	it('payload hash matches the canonical payload', async () => {
		const payload = { z: 1, a: 'x' };
		const event = await recordEvent(t.db, { action: 'a.b', targetType: 't', payload });
		expect(event.payloadSha256).toBe(sha256Hex(canonicalJson(payload)));
	});

	it('stores the authenticated actor', async () => {
		const event = await recordEvent(t.db, { action: 'a.b', targetType: 't', actor: t.owner });
		expect(event.actorUserId).toBe(t.owner.id);
		expect(event.actorType).toBe('user');
	});

	it('ignores an anonymous actor (system event)', async () => {
		const event = await recordEvent(t.db, { action: 'a.b', targetType: 't', actor: null });
		expect(event.actorUserId).toBeNull();
		expect(event.actorType).toBe('system');
	});

	it('truncates the user agent', async () => {
		const event = await recordEvent(t.db, {
			action: 'a.b',
			targetType: 't',
			meta: { userAgent: 'x'.repeat(2000) }
		});
		expect(event.userAgent).toHaveLength(1024);
	});

	it('links raffle and organisation', async () => {
		const raffle = await t.makeRaffle();
		const event = await recordEvent(t.db, {
			action: 'a.b',
			targetType: 'raffle',
			targetId: raffle.id,
			raffleId: raffle.id,
			organizationId: t.operator.id
		});
		expect(event.raffleId).toBe(raffle.id);
		expect(event.organizationId).toBe(t.operator.id);
	});

	it('joins the caller transaction: rolled back with it', async () => {
		await expect(
			t.db.transaction(async (tx) => {
				await recordEvent(tx, { action: 'a.b', targetType: 't' });
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(await t.db.select().from(auditEvents)).toHaveLength(0);
	});
});

describe('audit chain verification (Django AuditChainTests)', () => {
	async function three() {
		const events = [];
		for (let i = 0; i < 3; i++) {
			events.push(
				await recordEvent(t.db, {
					action: `a.${i}`,
					targetType: 't',
					payload: { i },
					meta: { ipAddress: '10.0.0.1', userAgent: 'ua' }
				})
			);
		}
		return events;
	}

	it('sequence is contiguous', async () => {
		const events = await three();
		expect(events.map((e) => e.sequence)).toEqual([1, 2, 3]);
	});

	it('an intact chain verifies', async () => {
		await three();
		expect(await verifyAuditChain(t.db)).toMatchObject({ ok: true, checked: 3 });
	});

	it('detects a tampered payload', async () => {
		const events = await three();
		await t.tamper((tx) =>
			tx
				.update(auditEvents)
				.set({ payload: { i: 99 } })
				.where(eq(auditEvents.id, events[1].id))
		);
		const result = await verifyAuditChain(t.db);
		expect(result.ok).toBe(false);
		expect(result.brokenAtSequence).toBe(2);
		expect(result.reason).toMatch(/payload/);
	});

	it('detects a tampered field covered by the hash', async () => {
		const events = await three();
		await t.tamper((tx) =>
			tx.update(auditEvents).set({ action: 'a.forged' }).where(eq(auditEvents.id, events[1].id))
		);
		expect((await verifyAuditChain(t.db)).ok).toBe(false);
	});

	it('detects a deleted event', async () => {
		const events = await three();
		await t.tamper((tx) => tx.delete(auditEvents).where(eq(auditEvents.id, events[1].id)));
		expect((await verifyAuditChain(t.db)).ok).toBe(false);
	});

	it('redacting IP and user agent keeps the chain valid', async () => {
		await three();
		await t.db.update(auditEvents).set({ ipAddress: null, userAgent: '' });
		expect((await verifyAuditChain(t.db)).ok).toBe(true);
	});

	it('detects a chain head that does not match the last event', async () => {
		await three();
		await t.tamper((tx) => tx.update(auditChainHead).set({ eventHash: 'f'.repeat(64) }));
		expect(await verifyAuditChain(t.db)).toMatchObject({
			ok: false,
			reason: expect.stringMatching(/chain head/)
		});
	});

	it('recomputes the same hash for a stored event', async () => {
		const [event] = await three();
		expect(computeEventHash(event)).toBe(event.eventHash);
		expect(payloadHash(event.payload)).toBe(event.payloadSha256);
	});

	it('concurrent writers never fork the chain', async () => {
		await Promise.all(
			Array.from({ length: 8 }, (_, i) => recordEvent(t.db, { action: `c.${i}`, targetType: 't' }))
		);
		const rows = await t.db.select().from(auditEvents).orderBy(asc(auditEvents.sequence));
		expect(rows.map((r) => r.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect((await verifyAuditChain(t.db)).ok).toBe(true);
	});
});

describe('ledger (Django PostTransactionTests)', () => {
	it('a balanced transaction shares one id', async () => {
		const tx = await postTransaction(t.db, {
			postings: postings(),
			currency: 'UYU',
			idempotencyKey: 't1',
			description: 'd'
		});
		const rows = await t.db.select().from(ledgerEntries).where(eq(ledgerEntries.transactionId, tx));
		expect(rows).toHaveLength(2);
		expect(await unbalancedTransactions(t.db)).toEqual([]);
	});

	it('refuses an unbalanced transaction and writes nothing', async () => {
		await expect(
			postTransaction(t.db, {
				postings: postings('10.00', '9.99'),
				currency: 'UYU',
				idempotencyKey: 't1',
				description: 'd'
			})
		).rejects.toThrow(UnbalancedTransaction);
		expect(await t.db.select().from(ledgerEntries)).toHaveLength(0);
	});

	it('refuses a single posting', async () => {
		await expect(
			postTransaction(t.db, {
				postings: postings().slice(0, 1),
				currency: 'UYU',
				idempotencyKey: 't1',
				description: 'd'
			})
		).rejects.toThrow(UnbalancedTransaction);
	});

	it('refuses non-positive amounts and more than two decimals', async () => {
		await expect(
			postTransaction(t.db, {
				postings: postings('0', '0'),
				currency: 'UYU',
				idempotencyKey: 'z',
				description: 'd'
			})
		).rejects.toThrow(/positive/);
		await expect(
			postTransaction(t.db, {
				postings: postings('1.001', '1.001'),
				currency: 'UYU',
				idempotencyKey: 'z',
				description: 'd'
			})
		).rejects.toThrow(/two decimal/);
	});

	it('an idempotency key cannot be reused', async () => {
		await postTransaction(t.db, {
			postings: postings(),
			currency: 'UYU',
			idempotencyKey: 't1',
			description: 'd'
		});
		await expect(
			postTransaction(t.db, {
				postings: postings(),
				currency: 'UYU',
				idempotencyKey: 't1',
				description: 'd'
			})
		).rejects.toThrow();
	});

	it('the database refuses an unbalanced transaction at commit (deferred trigger)', async () => {
		const transactionId = randomUUID();
		const base = { transactionId, currency: 'UYU', occurredAt: new Date(), description: 'raw' };
		await expect(
			t.db.transaction(async (tx) => {
				await tx.insert(ledgerEntries).values({
					...base,
					accountCode: 'cash_clearing',
					direction: 'debit',
					amount: '10.00',
					idempotencyKey: `${transactionId}:0`
				});
				await tx.insert(ledgerEntries).values({
					...base,
					accountCode: 'sales_holding',
					direction: 'credit',
					amount: '9.00',
					idempotencyKey: `${transactionId}:1`
				});
			})
		).rejects.toThrow(/unbalanced/);
	});

	it('ledger entries are immutable', async () => {
		const tx = await postTransaction(t.db, {
			postings: postings(),
			currency: 'UYU',
			idempotencyKey: 't1',
			description: 'd'
		});
		await expectDbError(
			t.db.update(ledgerEntries).set({ amount: '1.00' }).where(eq(ledgerEntries.transactionId, tx)),
			/immutable/
		);
	});

	it('verification detects tampering', async () => {
		const tx = await postTransaction(t.db, {
			postings: postings(),
			currency: 'UYU',
			idempotencyKey: 't1',
			description: 'd'
		});
		await t.tamper((db) =>
			db
				.update(ledgerEntries)
				.set({ amount: '1.00' })
				.where(
					sql`${ledgerEntries.transactionId} = ${tx} and ${ledgerEntries.direction} = 'credit'`
				)
		);
		expect(await unbalancedTransactions(t.db)).toHaveLength(1);
	});
});
