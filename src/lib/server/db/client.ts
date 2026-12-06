/**
 * Database client. `prepare: false` because the Supabase transaction pooler
 * (used at runtime and on Vercel) does not support prepared statements.
 */
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import { sslOptions } from './ssl';

function connect(url: string, max: number) {
	const sql = postgres(url, { prepare: false, max, onnotice: () => {}, ...sslOptions(url) });
	const db = drizzle(sql, { schema, casing: 'snake_case' });
	return { sql, db };
}

export type Db = ReturnType<typeof connect>['db'];

export interface DbHandle {
	db: Db;
	sql: postgres.Sql;
	close(): Promise<void>;
}

export function createDb(url: string, options: { max?: number } = {}): DbHandle {
	const { sql, db } = connect(url, options.max ?? 5);
	return { db, sql, close: () => sql.end({ timeout: 5 }) };
}
