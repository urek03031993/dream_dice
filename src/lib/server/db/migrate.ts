import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sslOptions } from './ssl';

/** Applies pending migrations from `drizzle/`. Use a session-pooler or direct URL. */
export async function runMigrations(url: string, migrationsFolder = 'drizzle'): Promise<void> {
	const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {}, ...sslOptions(url) });
	try {
		await migrate(drizzle(sql), { migrationsFolder });
	} finally {
		await sql.end({ timeout: 5 });
	}
}
