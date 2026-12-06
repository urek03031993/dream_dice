/** Compliance alerts and anti-money-laundering monitoring (port of `compliance.services`). */
import Decimal from 'decimal.js';
import { and, desc, eq, gte, sql, sum } from 'drizzle-orm';
import { Conflict, NotFound, ValidationError } from '../../common/errors';
import { addDays } from '../../common/time';
import { inTransaction, lockForUpdate, type Executor } from '../../db/tx';
import {
	complianceAlerts,
	orders,
	type AlertKind,
	type ComplianceAlert,
	type Order
} from '../../db/schema';
import { getConfig } from '../../runtime';
import { recordEvent } from '../audit/service';
import type { Actor } from '../types';

export const ROLLING_WINDOW_DAYS = 30;

export async function raiseAlert(
	executor: Executor,
	input: {
		kind: AlertKind;
		userId?: string | null;
		order?: Pick<Order, 'id' | 'raffleId'> | null;
		currency?: string;
		amount?: Decimal.Value | null;
		details?: Record<string, unknown>;
	}
): Promise<ComplianceAlert> {
	return inTransaction(executor, async (tx) => {
		const [alert] = await tx
			.insert(complianceAlerts)
			.values({
				kind: input.kind,
				userId: input.userId ?? null,
				orderId: input.order?.id ?? null,
				currency: input.currency ?? '',
				amount:
					input.amount === null || input.amount === undefined
						? null
						: new Decimal(input.amount).toFixed(2),
				details: input.details ?? {}
			})
			.returning();
		console.warn(`Compliance alert ${alert.id} raised: ${input.kind}`);
		await recordEvent(tx, {
			action: 'compliance.alert_raised',
			targetType: 'compliance_alert',
			targetId: alert.id,
			actorType: 'system',
			raffleId: input.order?.raffleId ?? null,
			payload: { kind: input.kind, order: input.order?.id ?? null }
		});
		return alert;
	});
}

/** Runs the AML thresholds against an order that has just been paid. */
export async function screenPaidOrder(
	executor: Executor,
	order: Order
): Promise<ComplianceAlert[]> {
	const thresholds = getConfig().amlThresholds[order.currency];
	if (!thresholds) return [];
	const alerts: ComplianceAlert[] = [];
	const total = new Decimal(order.totalAmount);

	if (total.gte(thresholds.single)) {
		alerts.push(
			await raiseAlert(executor, {
				kind: 'aml_single_transaction',
				userId: order.buyerId,
				order,
				currency: order.currency,
				amount: total,
				details: { threshold: thresholds.single.toFixed(2) }
			})
		);
	}

	const [row] = await executor
		.select({ total: sum(orders.totalAmount) })
		.from(orders)
		.where(
			and(
				eq(orders.buyerId, order.buyerId),
				eq(orders.currency, order.currency),
				eq(orders.status, 'paid'),
				gte(orders.paidAt, addDays(new Date(), -ROLLING_WINDOW_DAYS))
			)
		);
	const rolling = new Decimal(row?.total ?? 0);
	const [open] = await executor
		.select({ id: complianceAlerts.id })
		.from(complianceAlerts)
		.where(
			and(
				eq(complianceAlerts.userId, order.buyerId),
				eq(complianceAlerts.kind, 'aml_rolling_volume'),
				eq(complianceAlerts.currency, order.currency),
				eq(complianceAlerts.status, 'open')
			)
		)
		.limit(1);
	if (rolling.gte(thresholds.rolling30d) && !open) {
		alerts.push(
			await raiseAlert(executor, {
				kind: 'aml_rolling_volume',
				userId: order.buyerId,
				order,
				currency: order.currency,
				amount: rolling,
				details: {
					threshold: thresholds.rolling30d.toFixed(2),
					window_days: ROLLING_WINDOW_DAYS
				}
			})
		);
	}
	return alerts;
}

export async function resolveAlert(
	executor: Executor,
	input: { alertId: string; reviewer: Actor; status: 'dismissed' | 'reported'; note: string }
): Promise<ComplianceAlert> {
	if (input.status !== 'dismissed' && input.status !== 'reported') {
		throw new ValidationError('Invalid resolution.', { status: 'invalid' });
	}
	if (!input.note?.trim()) {
		throw new ValidationError('A resolution note is required.', { note: 'required' });
	}
	return inTransaction(executor, async (tx) => {
		const alert = await lockForUpdate(tx, complianceAlerts, input.alertId);
		if (!alert) throw new NotFound('Alert not found.');
		if (alert.status !== 'open') throw new Conflict('The alert has already been resolved.');
		const [updated] = await tx
			.update(complianceAlerts)
			.set({
				status: input.status,
				reviewedBy: input.reviewer.id,
				reviewedAt: new Date(),
				resolutionNote: input.note.trim()
			})
			.where(eq(complianceAlerts.id, alert.id))
			.returning();
		await recordEvent(tx, {
			action: `compliance.alert_${input.status}`,
			targetType: 'compliance_alert',
			targetId: alert.id,
			actor: input.reviewer,
			payload: { note: input.note.trim() }
		});
		return updated;
	});
}

export async function listAlerts(
	executor: Executor,
	filter: { status?: 'open' | 'dismissed' | 'reported'; limit?: number } = {}
) {
	return executor
		.select()
		.from(complianceAlerts)
		.where(filter.status ? eq(complianceAlerts.status, filter.status) : undefined)
		.orderBy(desc(complianceAlerts.createdAt))
		.limit(filter.limit ?? 200);
}

export async function countOpenAlerts(executor: Executor): Promise<number> {
	const [row] = await executor
		.select({ count: sql<number>`count(*)::int` })
		.from(complianceAlerts)
		.where(eq(complianceAlerts.status, 'open'));
	return row?.count ?? 0;
}
