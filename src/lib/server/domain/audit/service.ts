/**
 * Hash-chained audit event log (port of Django's `audit.services`).
 *
 * `recordEvent` locks the singleton chain head, links the new event to the
 * previous hash and advances the head, all inside the caller's transaction, so
 * an event only exists if the change it describes commits.
 */
import { asc, eq, sql } from 'drizzle-orm';
import { canonicalJson, sha256Hex } from '../../common/hashing';
import type { Executor } from '../../db/tx';
import { inTransaction } from '../../db/tx';
import { auditChainHead, auditEvents, type AuditEvent } from '../../db/schema';
import type { Actor, RequestMeta } from '../types';

export interface RecordEventInput {
	action: string;
	targetType: string;
	targetId?: string | null;
	actor?: Actor | null;
	actorType?: 'user' | 'system' | 'provider' | 'worker';
	raffleId?: string | null;
	organizationId?: string | null;
	payload?: Record<string, unknown>;
	meta?: RequestMeta;
}

type HashedFields = Pick<
	AuditEvent,
	| 'sequence'
	| 'action'
	| 'targetType'
	| 'targetId'
	| 'actorUserId'
	| 'actorType'
	| 'raffleId'
	| 'organizationId'
	| 'payloadSha256'
	| 'previousEventHash'
	| 'occurredAt'
>;

/** Covers everything except `ip_address` and `user_agent`, which retention may redact. */
export function computeEventHash(event: HashedFields): string {
	return sha256Hex(
		canonicalJson({
			sequence: event.sequence,
			action: event.action,
			target_type: event.targetType,
			target_id: event.targetId ?? null,
			actor_user_id: event.actorUserId ?? null,
			actor_type: event.actorType,
			raffle_id: event.raffleId ?? null,
			organization_id: event.organizationId ?? null,
			payload_sha256: event.payloadSha256,
			previous_event_hash: event.previousEventHash,
			occurred_at: event.occurredAt.toISOString()
		})
	);
}

export function payloadHash(payload: Record<string, unknown>): string {
	return sha256Hex(canonicalJson(payload));
}

export async function recordEvent(
	executor: Executor,
	input: RecordEventInput
): Promise<AuditEvent> {
	return inTransaction(executor, async (tx) => {
		await tx.insert(auditChainHead).values({ id: 1 }).onConflictDoNothing();
		const [head] = await tx
			.select()
			.from(auditChainHead)
			.where(eq(auditChainHead.id, 1))
			.for('update');

		// The payload is stored as it hashes: through canonical JSON, so Dates and
		// decimals are strings in both places and verification is exact.
		const payload = JSON.parse(canonicalJson(input.payload ?? {})) as Record<string, unknown>;
		const fields: HashedFields = {
			sequence: head.sequence + 1,
			action: input.action,
			targetType: input.targetType,
			targetId: input.targetId ?? null,
			actorUserId: input.actor?.id ?? null,
			actorType: input.actorType ?? (input.actor ? 'user' : 'system'),
			raffleId: input.raffleId ?? null,
			organizationId: input.organizationId ?? null,
			payloadSha256: payloadHash(payload),
			previousEventHash: head.eventHash,
			occurredAt: new Date()
		};
		const eventHash = computeEventHash(fields);

		const [event] = await tx
			.insert(auditEvents)
			.values({
				...fields,
				payload,
				eventHash,
				requestId: input.meta?.requestId ?? null,
				ipAddress: input.meta?.ipAddress ?? null,
				userAgent: (input.meta?.userAgent ?? '').slice(0, 1024)
			})
			.returning();

		await tx
			.update(auditChainHead)
			.set({ sequence: event.sequence, eventHash })
			.where(eq(auditChainHead.id, 1));
		return event;
	});
}

export interface ChainVerification {
	ok: boolean;
	checked: number;
	brokenAtSequence: number | null;
	reason: string;
}

/** Recomputes every hash and link; reports the first inconsistency. */
export async function verifyAuditChain(executor: Executor): Promise<ChainVerification> {
	let previousHash = '';
	let expectedSequence = 1;
	let checked = 0;
	const pageSize = 2000;
	let lastSequence = 0;

	for (;;) {
		const page = await executor
			.select()
			.from(auditEvents)
			.where(sql`${auditEvents.sequence} > ${lastSequence}`)
			.orderBy(asc(auditEvents.sequence))
			.limit(pageSize);
		for (const event of page) {
			const broken = (reason: string): ChainVerification => ({
				ok: false,
				checked,
				brokenAtSequence: event.sequence,
				reason
			});
			if (event.sequence !== expectedSequence) {
				return broken(`expected sequence ${expectedSequence}`);
			}
			if (event.previousEventHash !== previousHash) {
				return broken('previous_event_hash does not match the prior event');
			}
			if (event.payloadSha256 !== payloadHash(event.payload)) {
				return broken('payload does not match payload_sha256');
			}
			if (event.eventHash !== computeEventHash(event)) {
				return broken('event_hash does not match the event contents');
			}
			previousHash = event.eventHash;
			expectedSequence += 1;
			checked += 1;
			lastSequence = event.sequence;
		}
		if (page.length < pageSize) break;
	}

	const [head] = await executor.select().from(auditChainHead).where(eq(auditChainHead.id, 1));
	if (checked > 0 && (!head || head.eventHash !== previousHash)) {
		return {
			ok: false,
			checked,
			brokenAtSequence: null,
			reason: 'chain head does not match the last event'
		};
	}
	return { ok: true, checked, brokenAtSequence: null, reason: '' };
}
