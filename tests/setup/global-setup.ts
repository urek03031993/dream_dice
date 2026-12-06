/** Runs once before the `db` Vitest project: brings the test database up to date. */
import { runMigrations } from '../../src/lib/server/db/migrate';
import { loadEnvFile, resolveTestDatabase } from '../harness/env';

export default async function setup(): Promise<void> {
	loadEnvFile();
	const { directUrl } = resolveTestDatabase(process.env);
	await runMigrations(directUrl);
}
