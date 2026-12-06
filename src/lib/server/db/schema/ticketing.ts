/** Orders and tickets. */
import { sql } from 'drizzle-orm';
import {
	char,
	check,
	index,
	jsonb,
	smallint,
	timestamp,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { id, money, timestamps } from './columns';
import { raffles } from './raffles';

export const ticketStatuses = [
	'available',
	'reserved',
	'pending_payment',
	'issued',
	'eligible',
	'winner',
	'not_winner',
	'voided',
	'refunded',
	'disputed'
] as const;
export type TicketStatus = (typeof ticketStatuses)[number];
export const ticketStatus = appSchema.enum('ticket_status', ticketStatuses);

export const orderStatuses = [
	'draft',
	'pending_payment',
	'paid',
	'expired',
	'cancelled',
	'refunded',
	'disputed'
] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const orderStatus = appSchema.enum('order_status', orderStatuses);

export const orders = appSchema.table(
	'orders',
	{
		id: id(),
		...timestamps(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		buyerId: uuid().notNull(),
		publicReference: varchar({ length: 48 }).notNull().unique(),
		idempotencyKey: varchar({ length: 255 }).notNull().unique(),
		status: orderStatus().notNull().default('draft'),
		currency: char({ length: 3 }).notNull().default('UYU'),
		subtotalAmount: money().notNull(),
		totalAmount: money().notNull(),
		ticketCount: smallint().notNull(),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		paidAt: timestamp({ withTimezone: true }),
		cancelledAt: timestamp({ withTimezone: true }),
		buyerEmailSnapshot: varchar({ length: 254 }).notNull(),
		buyerFullNameSnapshot: varchar({ length: 255 }).notNull().default(''),
		buyerCountryCodeSnapshot: varchar({ length: 2 }).notNull().default(''),
		metadata: jsonb()
			.$type<Record<string, unknown>>()
			.notNull()
			.default(sql`'{}'::jsonb`)
	},
	(table) => [
		check('ck_order_total_positive', sql`${table.totalAmount} > 0`),
		check('ck_order_ticket_count_positive', sql`${table.ticketCount} > 0`),
		index().on(table.raffleId, table.status, table.createdAt),
		index().on(table.buyerId, table.createdAt),
		index().on(table.expiresAt, table.status)
	]
);

export const tickets = appSchema.table(
	'tickets',
	{
		id: id(),
		...timestamps(),
		raffleId: uuid()
			.notNull()
			.references(() => raffles.id),
		number: varchar({ length: 18 }).notNull(),
		normalizedNumber: varchar({ length: 18 }).notNull(),
		status: ticketStatus().notNull().default('available'),
		ownerId: uuid(),
		orderId: uuid().references(() => orders.id),
		reservedUntil: timestamp({ withTimezone: true }),
		issuedAt: timestamp({ withTimezone: true }),
		eligibilityConfirmedAt: timestamp({ withTimezone: true }),
		publicVerificationCode: varchar({ length: 64 }).notNull().unique()
	},
	(table) => [
		// A number cannot be sold twice; released numbers (voided, refunded) can be sold again.
		uniqueIndex('uq_ticket_raffle_number_taken')
			.on(table.raffleId, table.normalizedNumber)
			.where(sql`${table.status} not in ('available', 'voided', 'refunded')`),
		check(
			'ck_ticket_status_owner_order_consistency',
			sql`(${table.status} in ('available', 'reserved') and ${table.ownerId} is null and ${table.orderId} is null)
				or (${table.status} not in ('available', 'reserved') and ${table.orderId} is not null)`
		),
		index().on(table.raffleId, table.status, table.normalizedNumber),
		index().on(table.ownerId, table.status),
		index().on(table.orderId)
	]
);

export type Order = typeof orders.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
