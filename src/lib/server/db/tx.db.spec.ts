import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { integer, pgSchema, uuid } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { getTestDb, useCleanDatabase } from '../../../../tests/harness/db';
import { inTransaction, lockForUpdate } from './tx';

// A fixture table outside schema "app", so it never reaches real migrations.
const fixtures = pgSchema('test_fixtures');
const counters = fixtures.table('counters', {
	id: uuid('id').primaryKey(),
	value: integer('value').notNull()
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves for everyone once `parties` callers have arrived. */
function barrier(parties: number): () => Promise<void> {
	let arrived = 0;
	let release!: () => void;
	const open = new Promise<void>((resolve) => (release = resolve));
	return () => {
		arrived += 1;
		if (arrived === parties) release();
		return open;
	};
}

useCleanDatabase();

beforeAll(async () => {
	const { sql } = getTestDb();
	await sql`create schema if not exists test_fixtures`;
	await sql`
		create table if not exists test_fixtures.counters (id uuid primary key, value integer not null)
	`;
});

async function newCounter(value = 0): Promise<string> {
	const id = randomUUID();
	await getTestDb().db.insert(counters).values({ id, value });
	return id;
}

async function readCounter(id: string): Promise<number> {
	const [row] = await getTestDb().db.select().from(counters).where(eq(counters.id, id));
	return row.value;
}

describe('inTransaction', () => {
	it('commits when the work resolves', async () => {
		const id = await newCounter();
		await inTransaction(getTestDb().db, async (tx) => {
			await tx.update(counters).set({ value: 5 }).where(eq(counters.id, id));
		});
		expect(await readCounter(id)).toBe(5);
	});

	it('rolls back and rethrows when the work throws', async () => {
		const id = await newCounter();
		await expect(
			inTransaction(getTestDb().db, async (tx) => {
				await tx.update(counters).set({ value: 5 }).where(eq(counters.id, id));
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(await readCounter(id)).toBe(0);
	});

	it('nests as a savepoint: the inner failure is undone, the outer work commits', async () => {
		const id = await newCounter();
		await inTransaction(getTestDb().db, async (outer) => {
			await outer.update(counters).set({ value: 1 }).where(eq(counters.id, id));
			await expect(
				inTransaction(outer, async (inner) => {
					await inner.update(counters).set({ value: 99 }).where(eq(counters.id, id));
					throw new Error('inner failure');
				})
			).rejects.toThrow('inner failure');
		});
		expect(await readCounter(id)).toBe(1);
	});
});

describe('lockForUpdate', () => {
	// Barriers instead of sleeps: both transactions are open before either reads,
	// whatever the network latency, so the race is real in both tests.
	const increment = (
		id: string,
		lock: boolean,
		bothStarted: () => Promise<void>,
		afterRead: () => Promise<unknown>
	) =>
		inTransaction(getTestDb().db, async (tx) => {
			await bothStarted();
			const row = lock
				? await lockForUpdate(tx, counters, id)
				: (await tx.select().from(counters).where(eq(counters.id, id)))[0];
			await afterRead();
			await tx
				.update(counters)
				.set({ value: row!.value + 1 })
				.where(eq(counters.id, id));
		});

	it('returns the locked row, or undefined when it does not exist', async () => {
		const id = await newCounter(7);
		await inTransaction(getTestDb().db, async (tx) => {
			expect(await lockForUpdate(tx, counters, id)).toEqual({ id, value: 7 });
			expect(await lockForUpdate(tx, counters, randomUUID())).toBeUndefined();
		});
	});

	it('control: without the lock, concurrent read-modify-write loses an update', async () => {
		const id = await newCounter();
		const bothStarted = barrier(2);
		const bothRead = barrier(2); // both read 0 before either writes
		await Promise.all([
			increment(id, false, bothStarted, bothRead),
			increment(id, false, bothStarted, bothRead)
		]);
		expect(await readCounter(id)).toBe(1);
	});

	it('serialises concurrent writers so no update is lost', async () => {
		const id = await newCounter();
		const bothStarted = barrier(2); // the second lock is requested while the first is held
		await Promise.all([
			increment(id, true, bothStarted, () => sleep(100)),
			increment(id, true, bothStarted, () => sleep(100))
		]);
		expect(await readCounter(id)).toBe(2);
	});
});
