/** New tests (no Django equivalent): offline payments, declaration, reconciliation and statement import. */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
	complianceAlerts,
	ledgerEntries,
	orders,
	paymentDeclarations,
	playerProfiles,
	statementLines,
	tickets
} from '../../src/lib/server/db/schema';
import { createCheckout } from '../../src/lib/server/domain/ticketing/service';
import { documentHash } from '../../src/lib/server/domain/accounts/service';
import { closeRaffleSales } from '../../src/lib/server/domain/raffles/service';
import {
	confirmStatementLine,
	declarePayment,
	importStatement,
	normalizeReference,
	parseAmount,
	parseCsv,
	parseStatementDate,
	reviewDeclaration
} from '../../src/lib/server/domain/payments/offline';
import { unbalancedTransactions } from '../../src/lib/server/domain/ledger/service';
import { localDate } from '../../src/lib/server/common/time';
import { makePlayer, makeUser, useDomain } from '../harness/domain';

const t = useDomain();
const today = () => localDate();

async function offlineOrder(numbers = ['07'], buyer = t.buyer) {
	const raffle = await t.makeRaffle({ status: 'sales_open' });
	return {
		raffle,
		...(await createCheckout(t.db, {
			raffleId: raffle.id,
			buyer,
			selectedNumbers: numbers,
			idempotencyKey: `key-${crypto.randomUUID()}`,
			provider: 'manual',
			offlineMethod: 'redpagos'
		}))
	};
}

const declare = (orderId: string, reference = 'RP-001234', amount = '100.00', buyer = t.buyer) =>
	declarePayment(t.db, { buyer, orderId, reference, amount, paidOn: today() });

describe('parsing helpers', () => {
	it('normalises references', () => {
		expect(normalizeReference('rp-00 1234')).toBe('RP001234');
	});
	it('parses amounts in both locales', () => {
		expect(parseAmount('1.234,50').toFixed(2)).toBe('1234.50');
		expect(parseAmount('1,234.50').toFixed(2)).toBe('1234.50');
		expect(parseAmount('$U 500').toFixed(2)).toBe('500.00');
	});
	it('parses dates', () => {
		expect(parseStatementDate('14/11/2026')).toBe('2026-11-14');
		expect(parseStatementDate('2026-11-14 10:00')).toBe('2026-11-14');
	});
	it('parses quoted CSV with ; separators', () => {
		expect(parseCsv('a;b\n"x;1";"he said ""hi"""\n')).toEqual([
			['a', 'b'],
			['x;1', 'he said "hi"']
		]);
	});
});

describe('offline checkout and declaration', () => {
	it('declares a reference; the order waits for reconciliation and is not expired', async () => {
		const { order } = await offlineOrder();
		await declare(order.id);
		await t.db
			.update(orders)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(orders.id, order.id));
		const { expirePendingOrders } = await import('../../src/lib/server/domain/ticketing/expiry');
		expect(await expirePendingOrders(t.db, {})).toBe(0);
	});

	it('a reference can be used only once per method, and reuse raises an alert', async () => {
		const first = await offlineOrder(['01']);
		await declare(first.order.id);
		const second = await createCheckout(t.db, {
			raffleId: first.raffle.id,
			buyer: t.otherBuyer,
			selectedNumbers: ['02'],
			idempotencyKey: 'k-2-abcdef',
			provider: 'manual',
			offlineMethod: 'redpagos'
		});
		await expect(declare(second.order.id, 'rp 001234', '100.00', t.otherBuyer)).rejects.toThrow(
			/already used/
		);
		expect(
			await t.db
				.select()
				.from(complianceAlerts)
				.where(eq(complianceAlerts.kind, 'duplicate_payment_reference'))
		).toHaveLength(1);
	});

	it('only the buyer can declare, once, on a pending order', async () => {
		const { order } = await offlineOrder();
		await expect(declare(order.id, 'RP-1', '100.00', t.otherBuyer)).rejects.toThrow();
		await declare(order.id);
		await expect(declare(order.id, 'RP-999999')).rejects.toThrow(/already declared/);
	});

	it('stores the receipt photo in private storage', async () => {
		const { order } = await offlineOrder();
		const declaration = await declarePayment(t.db, {
			buyer: t.buyer,
			orderId: order.id,
			reference: 'RP-5555',
			amount: '100',
			paidOn: today(),
			receipt: {
				bytes: new Uint8Array([0xff, 0xd8, 1]),
				filename: 'talon.jpg',
				contentType: 'image/jpeg'
			}
		});
		expect(declaration.receiptDocumentId).toBeTruthy();
		expect([...t.store.files.keys()].some((k) => k.startsWith('payment-receipts/'))).toBe(true);
	});
});

describe('manual reconciliation', () => {
	it('approval issues the tickets and posts cash_clearing → sales_holding', async () => {
		const { order, payment } = await offlineOrder();
		const declaration = await declare(order.id);
		await reviewDeclaration(t.db, {
			declarationId: declaration.id,
			reviewer: t.staff,
			approve: true
		});
		const issued = await t.db.select().from(tickets).where(eq(tickets.orderId, order.id));
		expect(issued[0].status).toBe('issued');
		const entries = await t.db
			.select()
			.from(ledgerEntries)
			.where(eq(ledgerEntries.paymentId, payment.id));
		expect(entries.map((e) => `${e.direction}:${e.accountCode}`).sort()).toEqual([
			'credit:sales_holding',
			'debit:cash_clearing'
		]);
	});

	it('the reconciler can never be the buyer', async () => {
		await makePlayer(t.db, t.staff);
		const { order } = await offlineOrder(['07'], t.staff);
		const declaration = await declare(order.id, 'RP-777777', '100.00', t.staff);
		await expect(
			reviewDeclaration(t.db, { declarationId: declaration.id, reviewer: t.staff, approve: true })
		).rejects.toMatchObject({ code: 'separation_of_duties' });
	});

	it('rejection requires a reason and releases the numbers', async () => {
		const { order } = await offlineOrder();
		const declaration = await declare(order.id);
		await expect(
			reviewDeclaration(t.db, { declarationId: declaration.id, reviewer: t.staff, approve: false })
		).rejects.toThrow(/reason/);
		await reviewDeclaration(t.db, {
			declarationId: declaration.id,
			reviewer: t.staff,
			approve: false,
			reason: 'No figura en el extracto'
		});
		const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(row.status).toBe('cancelled');
	});

	it('refuses to approve a declared amount different from the order total', async () => {
		const { order } = await offlineOrder();
		const declaration = await declare(order.id, 'RP-1111', '90.00');
		await expect(
			reviewDeclaration(t.db, { declarationId: declaration.id, reviewer: t.staff, approve: true })
		).rejects.toThrow(/differs/);
	});

	it('unreconciled orders expire at sales close and stay out of the manifest', async () => {
		const { order, raffle } = await offlineOrder();
		await declare(order.id);
		const result = await closeRaffleSales(t.db, { actor: t.compliance, raffleId: raffle.id });
		expect(result).toMatchObject({ eligibleTicketCount: 0, expiredOrders: 1 });
		const [declaration] = await t.db
			.select()
			.from(paymentDeclarations)
			.where(eq(paymentDeclarations.orderId, order.id));
		expect(declaration.status).toBe('rejected');
	});
});

describe('statement import', () => {
	const csv = (rows: string[][]) =>
		['referencia,importe,fecha,cedula', ...rows.map((r) => r.join(','))].join('\n');

	it('exact reference + amount + date inside the window approves automatically', async () => {
		const { order } = await offlineOrder();
		await declare(order.id, 'RP-001234');
		const summary = await importStatement(t.db, {
			actor: t.staff,
			method: 'redpagos',
			filename: 'rp.csv',
			csvText: csv([['RP-001234', '100.00', today(), '']])
		});
		expect(summary).toMatchObject({ autoMatched: 1, partial: 0, unidentified: 0 });
		const [row] = await t.db.select().from(orders).where(eq(orders.id, order.id));
		expect(row.status).toBe('paid');
	});

	it('the same statement cannot be imported twice', async () => {
		const text = csv([['X-1', '1', today(), '']]);
		await importStatement(t.db, {
			actor: t.staff,
			method: 'redpagos',
			filename: 'a.csv',
			csvText: text
		});
		await expect(
			importStatement(t.db, {
				actor: t.staff,
				method: 'redpagos',
				filename: 'a.csv',
				csvText: text
			})
		).rejects.toThrow(/already imported/);
	});

	it('a partial match waits for a second staff member, not the importer', async () => {
		const { order } = await offlineOrder();
		await declare(order.id, 'RP-4444', '100.00');
		const summary = await importStatement(t.db, {
			actor: t.staff,
			method: 'redpagos',
			filename: 'p.csv',
			csvText: csv([['RP-4444', '90.00', today(), '']])
		});
		expect(summary.partial).toBe(1);
		const [line] = await t.db.select().from(statementLines);
		expect(line.matchNotes).toMatch(/amount/);
		await expect(
			confirmStatementLine(t.db, { lineId: line.id, actor: t.staff, approve: false, reason: 'x' })
		).rejects.toMatchObject({ code: 'separation_of_duties' });
		const second = await makeUser(t.db, 'second-staff');
		await t.db.execute(
			(await import('drizzle-orm'))
				.sql`insert into app.staff_members (user_id) values (${second.id})`
		);
		await confirmStatementLine(t.db, {
			lineId: line.id,
			actor: second,
			approve: false,
			reason: 'Importe distinto'
		});
		// The money still arrived: it is held as an unidentified receipt to be returned.
		const held = await t.db
			.select()
			.from(ledgerEntries)
			.where(eq(ledgerEntries.accountCode, 'unidentified_receipts'));
		expect(held).toHaveLength(1);
	});

	it('the payer national ID (blind index) matches a pending declaration with the exact amount', async () => {
		await t.db
			.update(playerProfiles)
			.set({ identityDocumentHash: documentHash('4.123.456-7') })
			.where(eq(playerProfiles.userId, t.buyer.id));
		const { order } = await offlineOrder();
		await declare(order.id, 'RP-DECLARED');
		const summary = await importStatement(t.db, {
			actor: t.staff,
			method: 'redpagos',
			filename: 'd.csv',
			csvText: csv([['OTRA-REF', '100.00', today(), '41234567']])
		});
		expect(summary.partial).toBe(1);
		const [line] = await t.db.select().from(statementLines);
		expect(line.matchNotes).toMatch(/matched by document/);
	});

	it('money with no order is posted to unidentified_receipts with an alert, never a ticket', async () => {
		const summary = await importStatement(t.db, {
			actor: t.staff,
			method: 'redpagos',
			filename: 'u.csv',
			csvText: csv([['NADIE-123', '500.00', today(), '']])
		});
		expect(summary.unidentified).toBe(1);
		const alerts = await t.db
			.select()
			.from(complianceAlerts)
			.where(eq(complianceAlerts.kind, 'unidentified_receipt'));
		expect(alerts).toHaveLength(1);
		expect(await unbalancedTransactions(t.db)).toEqual([]);
	});

	it('names a missing column', async () => {
		await expect(
			importStatement(t.db, {
				actor: t.staff,
				method: 'redpagos',
				filename: 'm.csv',
				csvText: 'ref,monto\nx,1'
			})
		).rejects.toThrow(/Column "referencia"/);
	});
});
