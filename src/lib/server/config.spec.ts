import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from './config';

const runtimeUrl = 'postgresql://postgres.devref:s3cret-pass@pooler.example.com:6543/postgres';
const sessionUrl = 'postgresql://postgres.devref:s3cret-pass@pooler.example.com:5432/postgres';

describe('parseConfig', () => {
	it('returns a typed config from valid variables', () => {
		const config = parseConfig({
			APP_ENV: 'test',
			DATABASE_URL: runtimeUrl,
			DIRECT_URL: sessionUrl
		});
		expect(config).toMatchObject({
			appEnv: 'test',
			databaseUrl: runtimeUrl,
			directUrl: sessionUrl,
			minimumPlayerAge: 18,
			maxTicketsPerOrder: 50,
			onlineReservationMinutes: 15,
			offlinePaymentTtlHours: 48
		});
		expect(config.amlThresholds.UYU.single.toFixed(0)).toBe('120000');
	});

	it('requires the secrets in production, naming each missing variable', () => {
		const run = () => parseConfig({ APP_ENV: 'production', DATABASE_URL: runtimeUrl });
		expect(run).toThrow(ConfigError);
		expect(run).toThrow(/FIELD_ENCRYPTION_KEYS.*CRON_SECRET.*SUPABASE_SERVICE_ROLE_KEY/);
	});

	it('uses a development key and simulated-gateway secret outside production', () => {
		const config = parseConfig({ DATABASE_URL: runtimeUrl });
		expect(config.fieldEncryptionKeys).toHaveLength(1);
		expect(config.webhookSecrets.simulated).toHaveLength(1);
	});

	it('parses webhook secrets per provider with rotation', () => {
		const config = parseConfig({
			DATABASE_URL: runtimeUrl,
			PAYMENT_WEBHOOK_SECRETS: 'simulated=new|old,mercado_pago=x'
		});
		expect(config.webhookSecrets).toEqual({ simulated: ['new', 'old'], mercado_pago: ['x'] });
	});

	it('rejects malformed AML thresholds by name', () => {
		expect(() => parseConfig({ DATABASE_URL: runtimeUrl, AML_THRESHOLDS_JSON: '{nope' })).toThrow(
			/AML_THRESHOLDS_JSON/
		);
	});

	it('defaults APP_ENV to development and DIRECT_URL to DATABASE_URL', () => {
		const config = parseConfig({ DATABASE_URL: runtimeUrl });
		expect(config.appEnv).toBe('development');
		expect(config.directUrl).toBe(runtimeUrl);
	});

	it('names a missing variable', () => {
		expect(() => parseConfig({})).toThrow(ConfigError);
		expect(() => parseConfig({})).toThrow(/DATABASE_URL/);
	});

	it('rejects an empty variable as if it were missing', () => {
		expect(() => parseConfig({ DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
	});

	it('rejects a non-postgres URL', () => {
		expect(() => parseConfig({ DATABASE_URL: 'https://example.com' })).toThrow(/DATABASE_URL/);
	});

	it('rejects an unknown APP_ENV', () => {
		expect(() => parseConfig({ APP_ENV: 'staging', DATABASE_URL: runtimeUrl })).toThrow(/APP_ENV/);
	});

	it('never echoes a secret value in the error message', () => {
		const leaky = 'mysql://root:s3cret-pass@db.example.com/app';
		let message = '';
		try {
			parseConfig({ DATABASE_URL: leaky, DIRECT_URL: 'not a url s3cret-pass' });
		} catch (error) {
			message = (error as Error).message;
		}
		expect(message).toMatch(/DATABASE_URL/);
		expect(message).not.toContain('s3cret-pass');
	});

	it('rejects a postgres URL that cannot be parsed, without echoing it', () => {
		// No host: postgres.js would throw a TypeError whose `input` holds the password.
		const malformed = 'postgresql://postgres.devref:s3cret-pass@:6543/postgres';
		let error: unknown;
		try {
			parseConfig({ DATABASE_URL: malformed });
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeInstanceOf(ConfigError);
		expect(String(error)).toMatch(/DATABASE_URL/);
		expect(inspect(error)).not.toContain('s3cret-pass');
	});
});
