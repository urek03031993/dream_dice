/**
 * Transactions for domain services.
 *
 * Pattern (same as the Django services): open a transaction, lock the
 * aggregate with `lockForUpdate`, validate its state, mutate, record the event.
 * Services accept an `Executor` so they can run inside a caller's transaction;
 * `inTransaction` then opens a savepoint instead of a new transaction.
 */
import { eq } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Db } from './client';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Executor = Db | Tx;

export function inTransaction<T>(executor: Executor, work: (tx: Tx) => Promise<T>): Promise<T> {
	// Db and Tx expose the same `transaction` signature; on a Tx it creates a savepoint.
	return (executor as Db).transaction(work);
}

/** `SELECT ... FOR UPDATE` by primary key. Blocks until other holders of the row commit. */
export async function lockForUpdate<T extends PgTable & { id: AnyPgColumn }>(
	tx: Tx,
	table: T,
	id: string
): Promise<T['$inferSelect'] | undefined> {
	const rows = await tx
		.select()
		.from(table as PgTable)
		.where(eq(table.id, id))
		.for('update');
	return rows[0] as T['$inferSelect'] | undefined;
}
