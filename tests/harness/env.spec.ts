import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { resolveTestDatabase, sameDatabase } from './env';

const pooler = 'aws-0-sa-east-1.pooler.supabase.com';
const dev6543 = `postgresql://postgres.devref:pw@${pooler}:6543/postgres`;
const dev5432 = `postgresql://postgres.devref:pw@${pooler}:5432/postgres`;
const test6543 = `postgresql://postgres.testref:pw@${pooler}:6543/postgres`;
const test5432 = `postgresql://postgres.testref:pw@${pooler}:5432/postgres`;
// "Direct connection" string from the Supabase dashboard: plain user, project ref in the host.
const devDirect = 'postgresql://postgres:pw@db.devref.supabase.co:5432/postgres';
// No host: `new URL()` rejects it, and Node's error keeps the whole input (password included).
const malformed = 'postgresql://postgres.devref:s3cret@:6543/postgres';

function thrownBy(fn: () => unknown): unknown {
	try {
		fn();
	} catch (error) {
		return error;
	}
	throw new Error('expected the call to throw');
}

describe('sameDatabase', () => {
	it('treats a different project on the same pooler as a different database', () => {
		expect(sameDatabase(test6543, dev6543)).toBe(false);
	});

	it('ignores port and password: same user, host and database is the same database', () => {
		expect(sameDatabase(dev6543, dev5432)).toBe(true);
		expect(
			sameDatabase(dev6543, `postgresql://postgres.devref:other@${pooler}:6543/postgres`)
		).toBe(true);
	});

	it('treats a different database name as different', () => {
		expect(
			sameDatabase('postgresql://u:p@localhost:5432/a', 'postgresql://u:p@localhost:5432/b')
		).toBe(false);
	});

	it('recognises one project through its direct connection and its pooler', () => {
		expect(sameDatabase(devDirect, dev6543)).toBe(true);
	});

	it('keeps two projects apart across connection formats', () => {
		expect(sameDatabase(devDirect, test6543)).toBe(false);
	});

	it('recognises the project of a pooler user with a custom role', () => {
		expect(sameDatabase(`postgresql://app_rw.devref:pw@${pooler}:6543/postgres`, dev6543)).toBe(
			true
		);
	});

	it('reads the project from a direct-connection host in any letter case', () => {
		expect(sameDatabase(devDirect.replace('db.devref', 'DB.DEVREF'), dev6543)).toBe(true);
	});
});

describe('resolveTestDatabase', () => {
	it('returns the test URLs', () => {
		expect(
			resolveTestDatabase({
				DATABASE_URL: dev6543,
				DIRECT_URL: dev5432,
				TEST_DATABASE_URL: test6543,
				TEST_DIRECT_URL: test5432
			})
		).toEqual({ url: test6543, directUrl: test5432 });
	});

	it('falls back to TEST_DATABASE_URL for migrations', () => {
		expect(resolveTestDatabase({ TEST_DATABASE_URL: test6543 }).directUrl).toBe(test6543);
	});

	it('explains how to fix a missing TEST_DATABASE_URL', () => {
		expect(() => resolveTestDatabase({})).toThrow(/TEST_DATABASE_URL is not set/);
	});

	it('refuses when the test URL is the dev database', () => {
		expect(() =>
			resolveTestDatabase({ DATABASE_URL: dev6543, TEST_DATABASE_URL: dev6543 })
		).toThrow(/Refusing to run/);
	});

	it('refuses when only the port differs from the dev database', () => {
		expect(() =>
			resolveTestDatabase({ DATABASE_URL: dev6543, TEST_DATABASE_URL: dev5432 })
		).toThrow(/Refusing to run/);
	});

	it('refuses when the test migration URL is the dev database', () => {
		expect(() =>
			resolveTestDatabase({
				DIRECT_URL: dev5432,
				TEST_DATABASE_URL: test6543,
				TEST_DIRECT_URL: dev5432
			})
		).toThrow(/Refusing to run/);
	});

	it('does not echo passwords when refusing', () => {
		expect(() =>
			resolveTestDatabase({
				DATABASE_URL: dev6543.replace(':pw@', ':s3cret@'),
				TEST_DATABASE_URL: dev6543.replace(':pw@', ':s3cret@')
			})
		).not.toThrow(/s3cret/);
	});

	it('refuses when the test URL is the dev direct connection', () => {
		expect(() =>
			resolveTestDatabase({ DATABASE_URL: dev6543, TEST_DATABASE_URL: devDirect })
		).toThrow(/Refusing to run/);
	});

	it('names a malformed test URL without echoing it', () => {
		const error = thrownBy(() => resolveTestDatabase({ TEST_DATABASE_URL: malformed }));
		expect(String(error)).toMatch(/TEST_DATABASE_URL is not a valid URL/);
		expect(inspect(error)).not.toMatch(/s3cret/);
	});

	it('names a malformed dev URL without echoing it', () => {
		const error = thrownBy(() =>
			resolveTestDatabase({ DIRECT_URL: malformed, TEST_DATABASE_URL: test6543 })
		);
		expect(String(error)).toMatch(/DIRECT_URL is not a valid URL/);
		expect(inspect(error)).not.toMatch(/s3cret/);
	});
});
