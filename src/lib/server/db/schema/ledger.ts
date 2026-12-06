/**
 * Double-entry ledger. Entries are append-only (immutability trigger) and are
 * only written by `postTransaction`. A deferred constraint trigger checks at
 * commit that every `transaction_id` balances and uses one currency.
 */
import { sql } from 'drizzle-orm';
import { char, check, index, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { createdAt, id, money } from './columns';

export const ledgerAccountCodes = [
	'cash_clearing',
	'psp_receivable',
	'sales_holding',
	'refunds_payable',
	'psp_fees',
	'chargebacks',
	'beneficiary_payable',
	'prize_expense',
	'delivery_expense',
	'unidentified_receipts'
] as const;
export type LedgerAccountCode = (typeof ledgerAccountCodes)[number];

export const ledgerAccountCode = appSchema.enum('ledger_account_code', ledgerAccountCodes);
export const ledgerDirection = appSchema.enum('ledger_direction', ['debit', 'credit']);

export const ledgerEntries = appSchema.table(
	'ledger_entries',
	{
		id: id(),
		createdAt: createdAt(),
		transactionId: uuid().notNull(),
		raffleId: uuid(),
		orderId: uuid(),
		paymentId: uuid(),
		accountCode: ledgerAccountCode().notNull(),
		direction: ledgerDirection().notNull(),
		currency: char({ length: 3 }).notNull(),
		amount: money().notNull(),
		externalReference: varchar({ length: 255 }).notNull().default(''),
		idempotencyKey: varchar({ length: 255 }).notNull().unique(),
		occurredAt: timestamp({ withTimezone: true }).notNull(),
		description: varchar({ length: 512 }).notNull()
	},
	(table) => [
		check('ck_ledger_entry_amount_positive', sql`${table.amount} > 0`),
		index().on(table.transactionId),
		index().on(table.raffleId, table.occurredAt),
		index().on(table.paymentId, table.occurredAt),
		index().on(table.accountCode, table.occurredAt)
	]
);

export type LedgerEntry = typeof ledgerEntries.$inferSelect;
