/**
 * TLS for database connections. postgres.js connects in plaintext unless told
 * otherwise, so every remote database (the Supabase poolers) gets `ssl: 'require'`.
 * A database on this machine (a local Postgres, the CI service container) usually
 * has no TLS, so it connects without. An `sslmode` in the URL always wins: the
 * option is then left out, because postgres.js prefers options over the URL.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function sslOptions(url: string): { ssl?: 'require' | false } {
	const parsed = new URL(url);
	if (parsed.searchParams.has('sslmode')) return {};
	return { ssl: LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) ? false : 'require' };
}
