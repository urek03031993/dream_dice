/**
 * Database access for `*.db.spec.ts` files. Call `useCleanDatabase()` at the top
 * of a spec: every test starts with all tables in schema `app` empty.
 *
 * Truncation (not a rolled-back wrapper transaction) is deliberate: deferred
 * constraint triggers, such as the ledger balance check, only fire on commit.
 */
import { afterAll, beforeEach } from 'vitest';
import { createDb, type DbHandle } from '../../src/lib/server/db/client';
import { loadEnvFile, resolveTestDatabase } from './env';

let handle: DbHandle | undefined;

export function getTestDb(): DbHandle {
	if (!handle) {
		loadEnvFile();
		handle = createDb(resolveTestDatabase(process.env).url, { max: 5 });
	}
	return handle;
}

export async function truncateAppTables(): Promise<void> {
	const { sql } = getTestDb();
	const tables = await sql<{ name: string }[]>`
		select format('%I.%I', schemaname, tablename) as name
		from pg_tables
		where schemaname = 'app'
	`;
	if (tables.length === 0) return;
	await sql.unsafe(
		`truncate table ${tables.map((table) => table.name).join(', ')} restart identity cascade`
	);
}

export async function closeTestDb(): Promise<void> {
	if (handle) {
		await handle.close();
		handle = undefined;
	}
}

export function useCleanDatabase(): void {
	beforeEach(truncateAppTables);
	afterAll(closeTestDb);
}
