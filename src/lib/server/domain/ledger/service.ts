/**
 * Balanced double-entry postings (port of Django's `ledger.services`).
 * Never insert ledger rows directly: `postTransaction` validates the postings,
 * and the database re-checks the balance at commit with a deferred trigger.
 */
import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { sql } from 'drizzle-orm';
import type { Executor } from '../../db/tx';
import { inTransaction } from '../../db/tx';
import { ledgerEntries, type LedgerAccountCode } from '../../db/schema';

export class UnbalancedTransaction extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UnbalancedTransaction';
	}
}

export interface Posting {
	direction: 'debit' | 'credit';
	accountCode: LedgerAccountCode;
	amount: Decimal.Value;
}

export interface PostTransactionInput {
	postings: Posting[];
	currency: string;
	idempotencyKey: string;
	description: string;
	raffleId?: string | null;
	orderId?: string | null;
	paymentId?: string | null;
	externalReference?: string;
	occurredAt?: Date;
}

/** Writes all postings atomically; refuses anything that does not balance. Returns the transaction id. */
export async function postTransaction(
	executor: Executor,
	input: PostTransactionInput
): Promise<string> {
	const { postings } = input;
	if (postings.length < 2) {
		throw new UnbalancedTransaction('A transaction needs at least two postings.');
	}
	let debits = new Decimal(0);
	let credits = new Decimal(0);
	const amounts = postings.map((posting) => {
		if (posting.direction !== 'debit' && posting.direction !== 'credit') {
			throw new UnbalancedTransaction(`Invalid direction: ${String(posting.direction)}`);
		}
		const amount = new Decimal(posting.amount);
		if (!amount.isFinite() || amount.lte(0)) {
			throw new UnbalancedTransaction('Posting amounts must be positive.');
		}
		if (amount.decimalPlaces() > 2) {
			throw new UnbalancedTransaction('Posting amounts have at most two decimal places.');
		}
		if (posting.direction === 'debit') debits = debits.plus(amount);
		else credits = credits.plus(amount);
		return amount;
	});
	if (!debits.eq(credits)) {
		throw new UnbalancedTransaction(
			`Debits ${debits.toFixed(2)} != credits ${credits.toFixed(2)}.`
		);
	}

	const transactionId = randomUUID();
	const occurredAt = input.occurredAt ?? new Date();
	await inTransaction(executor, (tx) =>
		tx.insert(ledgerEntries).values(
			postings.map((posting, index) => ({
				transactionId,
				raffleId: input.raffleId ?? null,
				orderId: input.orderId ?? null,
				paymentId: input.paymentId ?? null,
				accountCode: posting.accountCode,
				direction: posting.direction,
				currency: input.currency,
				amount: amounts[index].toFixed(2),
				externalReference: input.externalReference ?? '',
				idempotencyKey: `${input.idempotencyKey}:${index}`,
				occurredAt,
				description: input.description.slice(0, 512)
			}))
		)
	);
	return transactionId;
}

export interface LedgerProblem {
	transactionId: string;
	currency: string | string[];
	balance: string | null;
}

/** Every transaction whose debits and credits differ, or that mixes currencies. */
export async function unbalancedTransactions(executor: Executor): Promise<LedgerProblem[]> {
	const unbalanced = await executor
		.select({
			transactionId: ledgerEntries.transactionId,
			currency: ledgerEntries.currency,
			balance: sql<string>`sum(case when ${ledgerEntries.direction} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end)`
		})
		.from(ledgerEntries)
		.groupBy(ledgerEntries.transactionId, ledgerEntries.currency)
		.having(
			sql`sum(case when ${ledgerEntries.direction} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end) <> 0`
		);
	const mixed = await executor
		.select({
			transactionId: ledgerEntries.transactionId,
			currencies: sql<
				string[]
			>`array_agg(distinct ${ledgerEntries.currency} order by ${ledgerEntries.currency})`
		})
		.from(ledgerEntries)
		.groupBy(ledgerEntries.transactionId)
		.having(sql`count(distinct ${ledgerEntries.currency}) > 1`);
	return [
		...unbalanced.map((row) => ({ ...row, balance: String(row.balance) })),
		...mixed.map((row) => ({
			transactionId: row.transactionId,
			currency: row.currencies,
			balance: null
		}))
	];
}

/** Account balance (debits minus credits) for reports and the panel. */
export async function accountBalances(
	executor: Executor,
	filter: { raffleId?: string } = {}
): Promise<{ accountCode: LedgerAccountCode; currency: string; balance: string }[]> {
	return executor
		.select({
			accountCode: ledgerEntries.accountCode,
			currency: ledgerEntries.currency,
			balance: sql<string>`sum(case when ${ledgerEntries.direction} = 'debit' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end)::text`
		})
		.from(ledgerEntries)
		.where(filter.raffleId ? sql`${ledgerEntries.raffleId} = ${filter.raffleId}` : undefined)
		.groupBy(ledgerEntries.accountCode, ledgerEntries.currency)
		.orderBy(ledgerEntries.accountCode, ledgerEntries.currency);
}
