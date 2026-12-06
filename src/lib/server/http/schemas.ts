/** Zod input schemas shared by the JSON API and the form actions (they replace DRF serializers). */
import { z } from 'zod';
import { offlinePaymentMethods } from '../db/schema';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
export const money = z.union([z.string(), z.number()]).transform((value) => String(value));
const checkbox = z
	.union([z.boolean(), z.literal('on'), z.literal('true'), z.literal('false'), z.literal('')])
	.optional()
	.transform((value) => value === true || value === 'on' || value === 'true');
const dateTime = z.coerce.date();

export const registerSchema = z.object({
	email: z.email(),
	password: z.string().min(10, 'At least 10 characters.'),
	full_name: z.string().trim().min(2).max(255),
	phone: z.string().trim().min(6).max(32),
	date_of_birth: isoDate,
	country_code: z.string().length(2).default('UY'),
	terms_version: z.string(),
	privacy_version: z.string(),
	marketing_consent: checkbox
});

export const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });

export const consentSchema = z.object({
	terms_version: z.string(),
	privacy_version: z.string(),
	marketing_consent: checkbox
});

export const kycSchema = z.object({
	date_of_birth: isoDate,
	country_code: z.string().length(2).default('UY'),
	identity_document_type: z.enum(['national_id', 'passport', 'other']),
	identity_document_number: z.string().trim().min(5).max(32)
});

export const reviewSchema = z.object({
	approve: z
		.union([z.boolean(), z.enum(['true', 'false'])])
		.transform((v) => v === true || v === 'true'),
	reason: z.string().trim().max(1000).optional().default('')
});

export const accountStatusSchema = z.object({
	status: z.enum(['active', 'frozen']),
	reason: z.string().trim().min(1)
});

export const spendingLimitSchema = z.object({
	period: z.enum(['day', 'week', 'month']),
	currency: z.string().length(3).default('UYU'),
	amount: z
		.union([z.string(), z.number(), z.null()])
		.transform((value) => (value === null || value === '' ? null : String(value)))
});

export const selfExclusionSchema = z.object({
	days: z
		.union([z.number(), z.string(), z.null()])
		.transform((value) =>
			value === null || value === '' || value === 'permanent' ? null : Number(value)
		),
	reason: z.string().max(255).optional().default('')
});

export const checkoutSchema = z.object({
	raffle_id: z.uuid(),
	quantity: z.coerce.number().int().min(1).optional(),
	selected_numbers: z
		.union([z.array(z.string()), z.string()])
		.optional()
		.transform((value) =>
			(Array.isArray(value) ? value : (value ?? '').split(/[\s,]+/))
				.map((n) => n.trim())
				.filter(Boolean)
		),
	provider: z.enum(['simulated', 'mercado_pago', 'manual']),
	offline_method: z.enum(offlinePaymentMethods).optional().nullable(),
	idempotency_key: z.string().min(8).max(255)
});

export const declarationSchema = z.object({
	reference: z.string().trim().min(4).max(128),
	amount: money,
	paid_on: isoDate,
	payer_phone: z.string().trim().max(32).optional().default('')
});

export const raffleDraftSchema = z.object({
	operator_id: z.uuid(),
	beneficiary_id: z.uuid(),
	public_slug: z.string().trim().min(3).max(120),
	public_name: z.string().trim().min(3).max(255),
	public_description: z.string().trim().min(10),
	currency: z.string().length(3).default('UYU'),
	ticket_price: money,
	total_ticket_capacity: z.coerce.number().int().min(1),
	ticket_digits: z.coerce.number().int().min(1).max(18),
	sales_open_at: dateTime.optional().nullable(),
	sales_close_at: dateTime,
	official_draw_at: dateTime,
	allowed_delivery_countries: z
		.union([z.array(z.string()), z.string()])
		.transform((value) => (Array.isArray(value) ? value : value.split(/[\s,]+/)).filter(Boolean)),
	regulatory_reference: z.string().max(255).optional().default('')
});

export const prizeSchema = z.object({
	position: z.coerce.number().int().min(1).optional(),
	title: z.string().trim().min(2).max(255),
	description: z.string().trim().min(2),
	brand: z.string().max(128).optional().default(''),
	model: z.string().max(128).optional().default(''),
	serial_number: z.string().max(128).optional().default(''),
	market_value_amount: money,
	market_value_currency: z.string().length(3).optional(),
	valuation_date: isoDate,
	owner_organization_id: z.uuid(),
	delivery_responsible_id: z.uuid(),
	delivery_countries: z
		.union([z.array(z.string()), z.string()])
		.transform((value) => (Array.isArray(value) ? value : value.split(/[\s,]+/)).filter(Boolean)),
	delivery_location_description: z.string().trim().min(2),
	delivery_deadline_days: z.coerce.number().int().min(1),
	image_url: z.string().max(1024).optional().default('')
});

export const drawRuleSchema = z.object({
	official_source_type: z.enum(['dnlq_lottery', 'dnlq_quiniela', 'other_authorized']),
	official_source_name: z.string().trim().min(2),
	official_source_url: z.url(),
	draw_identifier: z.string().trim().min(1),
	source_field: z.string().trim().min(1).default('first_prize_number'),
	matching_method: z.enum(['exact', 'last_n_digits']),
	digits: z.coerce.number().int().min(1).max(18).optional(),
	unsold_winning_number_policy: z.string().trim().min(5).max(128)
});

export const publishSchema = z.object({
	legal_terms_document_id: z.uuid(),
	regulatory_document_id: z.uuid(),
	draw_rule_id: z.uuid(),
	prize_ids: z.union([z.array(z.uuid()), z.uuid()]).transform((v) => (Array.isArray(v) ? v : [v]))
});

export const closeSalesSchema = z.object({
	closing_reason: z.string().max(500).optional().default('')
});

export const validateResultSchema = z.object({
	expected_normalized_value: z.string().trim().min(1)
});

export const awardReviewSchema = reviewSchema.extend({ award_id: z.uuid() });

export const claimSchema = z.object({
	delivery_country: z.string().length(2),
	recipient_name: z.string().trim().min(2).max(255),
	delivery_address: z.string().trim().min(5).max(1000),
	contact_phone: z.string().trim().min(6).max(32)
});

export const dispatchSchema = z.object({
	carrier_name: z.string().trim().min(2).max(128),
	tracking_number: z.string().trim().min(2).max(255)
});

export const resolveAlertSchema = z.object({
	status: z.enum(['dismissed', 'reported']),
	note: z.string().trim().min(1)
});
