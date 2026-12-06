import { describe, expect, it } from 'vitest';
import { sslOptions } from './ssl';

describe('sslOptions', () => {
	it('requires TLS for a remote database such as the Supabase pooler', () => {
		expect(
			sslOptions('postgresql://postgres.ref:pw@aws-0-sa-east-1.pooler.supabase.com:6543/postgres')
		).toEqual({ ssl: 'require' });
	});

	it('leaves TLS off for a database on this machine (local or CI container)', () => {
		for (const host of ['localhost', '127.0.0.1', '[::1]']) {
			expect(sslOptions(`postgresql://postgres:postgres@${host}:5432/postgres`)).toEqual({
				ssl: false
			});
		}
	});

	it('defers to an sslmode set in the URL', () => {
		expect(sslOptions('postgresql://u:p@db.example.com:5432/app?sslmode=verify-full')).toEqual({});
	});
});
