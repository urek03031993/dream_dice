/**
 * Server configuration, read from environment variables and validated once.
 *
 * Pure on purpose: callers pass the variables in. SvelteKit passes
 * `$env/dynamic/private` (see `db/index.ts`); scripts and tests pass `process.env`.
 * Error messages name the variable but never repeat its value, because database
 * URLs and keys are secrets.
 *
 * Business thresholds live here too (same names and defaults as the Django
 * settings), so services read them from config instead of hardcoding them.
 */
import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';

// The parse check matters: the postgres.js error for an unparseable URL carries the
// whole URL, password included, so it must be caught here with a fixed message.
const postgresUrl = z
	.string()
	.regex(/^postgres(ql)?:\/\//, { message: 'must be a postgres:// or postgresql:// URL' })
	.refine((value) => URL.canParse(value) && new URL(value).hostname !== '', {
		message: 'is not a valid URL'
	});

const httpUrl = z.string().refine((value) => /^https?:\/\//.test(value) && URL.canParse(value), {
	message: 'must be an http(s) URL'
});

const int = (fallback: number) => z.coerce.number().int().nonnegative().default(fallback);
const bool = (fallback: boolean) =>
	z
		.enum(['0', '1', 'true', 'false'])
		.transform((value) => value === '1' || value === 'true')
		.default(fallback);

const schema = z.object({
	APP_ENV: z.enum(['development', 'test', 'production']).default('development'),
	DATABASE_URL: postgresUrl,
	DIRECT_URL: postgresUrl.optional(),

	PUBLIC_BASE_URL: httpUrl.default('http://localhost:5173'),
	PUBLIC_SUPABASE_URL: httpUrl.optional(),
	PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
	SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),

	FIELD_ENCRYPTION_KEYS: z.string().optional(),
	MFA_ENFORCED: bool(true),
	CRON_SECRET: z.string().min(16, { message: 'must be at least 16 characters' }).optional(),

	PAYMENT_WEBHOOK_SECRETS: z.string().optional(),
	PAYMENT_WEBHOOK_TOLERANCE_SECONDS: int(300),
	MERCADO_PAGO_ACCESS_TOKEN: z.string().optional(),
	MERCADO_PAGO_WEBHOOK_SECRET: z.string().optional(),

	MINIMUM_PLAYER_AGE: int(18),
	KYC_REQUIRED_FOR_PURCHASE: bool(true),
	LEGAL_TERMS_VERSION: z.string().default('2026-10'),
	PRIVACY_POLICY_VERSION: z.string().default('2026-10'),
	SPENDING_LIMIT_INCREASE_DELAY_HOURS: int(24),
	MIN_SELF_EXCLUSION_DAYS: int(30),
	MAX_TICKETS_PER_ORDER: int(50),
	ONLINE_RESERVATION_MINUTES: int(15),
	OFFLINE_PAYMENT_TTL_HOURS: int(48),
	AML_THRESHOLDS_JSON: z.string().optional(),
	OPERATIONAL_DATA_RETENTION_DAYS: int(90),
	FINANCIAL_RECORD_RETENTION_DAYS: int(5 * 365)
});

export interface AmlThreshold {
	single: Decimal;
	rolling30d: Decimal;
}

export interface Config {
	appEnv: 'development' | 'test' | 'production';
	/** Transaction pooler: used at runtime. */
	databaseUrl: string;
	/** Session pooler: used by migrations. Falls back to `databaseUrl`. */
	directUrl: string;
	publicBaseUrl: string;
	supabase: { url?: string; publishableKey?: string; serviceRoleKey?: string };
	/** Base64 AES-256 keys; the first encrypts, all decrypt. */
	fieldEncryptionKeys: string[];
	mfaEnforced: boolean;
	cronSecret?: string;
	/** provider → secrets (current first, previous ones kept for rotation). */
	webhookSecrets: Record<string, string[]>;
	webhookToleranceSeconds: number;
	mercadoPago: { accessToken?: string; webhookSecret?: string };
	minimumPlayerAge: number;
	kycRequiredForPurchase: boolean;
	legalTermsVersion: string;
	privacyPolicyVersion: string;
	spendingLimitIncreaseDelayHours: number;
	minSelfExclusionDays: number;
	maxTicketsPerOrder: number;
	onlineReservationMinutes: number;
	offlinePaymentTtlHours: number;
	amlThresholds: Record<string, AmlThreshold>;
	operationalDataRetentionDays: number;
	financialRecordRetentionDays: number;
}

export class ConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ConfigError';
	}
}

export const DEFAULT_AML_THRESHOLDS: Record<string, { single: string; rolling_30d: string }> = {
	UYU: { single: '120000', rolling_30d: '400000' },
	USD: { single: '3000', rolling_30d: '10000' }
};

/** Empty strings count as unset, so `DATABASE_URL=` in .env reads as "missing". */
function withoutEmpty(source: Record<string, string | undefined>) {
	return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
}

/** `provider=secret[|previous],other=secret`, the same format as Django's setting. */
export function parseWebhookSecrets(value: string | undefined): Record<string, string[]> {
	const result: Record<string, string[]> = {};
	for (const entry of (value ?? '').split(',')) {
		const [provider, secrets] = entry.split('=', 2).map((part) => part?.trim());
		if (!provider || !secrets) continue;
		result[provider] = secrets
			.split('|')
			.map((secret) => secret.trim())
			.filter(Boolean);
	}
	return result;
}

/** Outside production the simulated gateway works without configuration. */
function withDevSimulatedSecret(secrets: Record<string, string[]>, appEnv: string) {
	if (appEnv !== 'production' && !secrets.simulated?.length) {
		return { ...secrets, simulated: ['dev-simulated-gateway-secret'] };
	}
	return secrets;
}

function parseAmlThresholds(value: string | undefined): Record<string, AmlThreshold> {
	let raw: unknown = DEFAULT_AML_THRESHOLDS;
	if (value) {
		try {
			raw = JSON.parse(value);
		} catch {
			throw new ConfigError('Invalid server configuration. AML_THRESHOLDS_JSON: is not JSON');
		}
	}
	const parsed = z
		.record(z.string(), z.object({ single: z.coerce.string(), rolling_30d: z.coerce.string() }))
		.safeParse(raw);
	if (!parsed.success) {
		throw new ConfigError(
			'Invalid server configuration. AML_THRESHOLDS_JSON: expected {"UYU": {"single", "rolling_30d"}}'
		);
	}
	return Object.fromEntries(
		Object.entries(parsed.data).map(([currency, limits]) => [
			currency,
			{ single: new Decimal(limits.single), rolling30d: new Decimal(limits.rolling_30d) }
		])
	);
}

/**
 * Development and tests get a stable, well-known key so local data stays readable.
 * Production must set FIELD_ENCRYPTION_KEYS (enforced below).
 */
export const DEV_ENCRYPTION_KEY = createHash('sha256')
	.update('dream-dice-development-only')
	.digest()
	.toString('base64');

export function parseConfig(source: Record<string, string | undefined>): Config {
	const result = schema.safeParse(withoutEmpty(source));
	if (!result.success) {
		const problems = result.error.issues
			.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
			.join('; ');
		throw new ConfigError(`Invalid server configuration. ${problems}`);
	}
	const env = result.data;
	const keys = (env.FIELD_ENCRYPTION_KEYS ?? '')
		.split(',')
		.map((key) => key.trim())
		.filter(Boolean);

	if (env.APP_ENV === 'production') {
		const missing = [
			['FIELD_ENCRYPTION_KEYS', keys.length > 0],
			['CRON_SECRET', !!env.CRON_SECRET],
			['PUBLIC_SUPABASE_URL', !!env.PUBLIC_SUPABASE_URL],
			['PUBLIC_SUPABASE_PUBLISHABLE_KEY', !!env.PUBLIC_SUPABASE_PUBLISHABLE_KEY],
			['SUPABASE_SERVICE_ROLE_KEY', !!env.SUPABASE_SERVICE_ROLE_KEY]
		]
			.filter(([, present]) => !present)
			.map(([name]) => name);
		if (missing.length > 0) {
			throw new ConfigError(
				`Invalid server configuration. Required in production: ${missing.join(', ')}`
			);
		}
	}

	return {
		appEnv: env.APP_ENV,
		databaseUrl: env.DATABASE_URL,
		directUrl: env.DIRECT_URL ?? env.DATABASE_URL,
		publicBaseUrl: env.PUBLIC_BASE_URL.replace(/\/$/, ''),
		supabase: {
			url: env.PUBLIC_SUPABASE_URL,
			publishableKey: env.PUBLIC_SUPABASE_PUBLISHABLE_KEY,
			serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY
		},
		fieldEncryptionKeys: keys.length > 0 ? keys : [DEV_ENCRYPTION_KEY],
		mfaEnforced: env.MFA_ENFORCED,
		cronSecret: env.CRON_SECRET,
		webhookSecrets: withDevSimulatedSecret(
			parseWebhookSecrets(env.PAYMENT_WEBHOOK_SECRETS),
			env.APP_ENV
		),
		webhookToleranceSeconds: env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS,
		mercadoPago: {
			accessToken: env.MERCADO_PAGO_ACCESS_TOKEN,
			webhookSecret: env.MERCADO_PAGO_WEBHOOK_SECRET
		},
		minimumPlayerAge: env.MINIMUM_PLAYER_AGE,
		kycRequiredForPurchase: env.KYC_REQUIRED_FOR_PURCHASE,
		legalTermsVersion: env.LEGAL_TERMS_VERSION,
		privacyPolicyVersion: env.PRIVACY_POLICY_VERSION,
		spendingLimitIncreaseDelayHours: env.SPENDING_LIMIT_INCREASE_DELAY_HOURS,
		minSelfExclusionDays: env.MIN_SELF_EXCLUSION_DAYS,
		maxTicketsPerOrder: env.MAX_TICKETS_PER_ORDER,
		onlineReservationMinutes: env.ONLINE_RESERVATION_MINUTES,
		offlinePaymentTtlHours: env.OFFLINE_PAYMENT_TTL_HOURS,
		amlThresholds: parseAmlThresholds(env.AML_THRESHOLDS_JSON),
		operationalDataRetentionDays: env.OPERATIONAL_DATA_RETENTION_DAYS,
		financialRecordRetentionDays: env.FINANCIAL_RECORD_RETENTION_DAYS
	};
}
