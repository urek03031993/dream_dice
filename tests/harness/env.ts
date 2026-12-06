/**
 * Locates the test database and refuses to use anything that looks like the
 * dev database: every test run truncates all tables in schema `app`.
 */
import { existsSync } from 'node:fs';

/** Loads `.env` into process.env when it exists (CI has none and sets variables directly). */
export function loadEnvFile(path = '.env'): void {
	if (existsSync(path)) process.loadEnvFile(path);
}

/**
 * The Supabase project a URL reaches, if it names one: the pooler puts the ref in
 * the user (`<role>.<ref>`, any role), the direct connection in the host
 * (`db.<ref>.supabase.co`). `postgresql:` hosts are not lowercased by `URL`.
 */
function supabaseProjectRef(url: URL): string | undefined {
	return (
		/^[^.]+\.([a-z0-9]+)$/.exec(url.username.toLowerCase())?.[1] ??
		/^db\.([a-z0-9]+)\.supabase\.co$/.exec(url.hostname.toLowerCase())?.[1]
	);
}

/**
 * Same database name plus the same Supabase project means same database, whatever
 * the connection format (transaction pooler 6543, session pooler 5432, direct
 * connection). Without a project ref (a local or CI Postgres), same user and host.
 * Port and password are always ignored.
 */
export function sameDatabase(a: string, b: string): boolean {
	const left = new URL(a);
	const right = new URL(b);
	if (left.pathname !== right.pathname) return false;
	const leftRef = supabaseProjectRef(left);
	const rightRef = supabaseProjectRef(right);
	if (leftRef || rightRef) return leftRef === rightRef;
	return left.username === right.username && left.hostname === right.hostname;
}

/**
 * `new URL()` keeps the whole input on its error, password included, and Node and
 * Vitest print it. Name the variable instead and drop the original error.
 */
function assertValidUrl(name: string, value: string): void {
	if (!URL.canParse(value)) throw new Error(`${name} is not a valid URL. See .env.example.`);
}

export function resolveTestDatabase(env: Record<string, string | undefined>): {
	url: string;
	directUrl: string;
} {
	const url = env.TEST_DATABASE_URL;
	if (!url) {
		throw new Error(
			'TEST_DATABASE_URL is not set. Copy .env.example to .env and point the TEST_* variables ' +
				'at the Supabase "dream-dice-test" project.'
		);
	}
	const directUrl = env.TEST_DIRECT_URL || url;
	for (const name of ['TEST_DATABASE_URL', 'TEST_DIRECT_URL', 'DATABASE_URL', 'DIRECT_URL']) {
		const value = env[name];
		if (value) assertValidUrl(name, value);
	}
	const devUrls = [env.DATABASE_URL, env.DIRECT_URL].filter((value): value is string => !!value);
	for (const testUrl of [url, directUrl]) {
		if (devUrls.some((devUrl) => sameDatabase(testUrl, devUrl))) {
			throw new Error(
				'A TEST_* database URL points at the same database as DATABASE_URL or DIRECT_URL. ' +
					'Refusing to run: the test harness truncates every table.'
			);
		}
	}
	return { url, directUrl };
}
