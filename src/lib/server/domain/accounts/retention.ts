/** Retention policy: redact operational data, anonymise erased accounts, prune rate-limit counters. */
import type { Executor } from '../../db/tx';
import { pruneCounters } from '../../http/rate-limit';
import { anonymizeAuthUser } from './auth';
import { anonymizeUser, erasureCandidates, redactOperationalData } from './service';

export async function purgePersonalData(executor: Executor, now = new Date()) {
	const redacted = await redactOperationalData(executor, now);
	let anonymized = 0;
	let waiting = 0;
	for (const { userId } of await erasureCandidates(executor)) {
		if (await anonymizeUser(executor, { userId, now })) {
			anonymized++;
			try {
				await anonymizeAuthUser(userId);
			} catch (error) {
				console.error(`Auth anonymisation failed for ${userId}:`, (error as Error).message);
			}
		} else {
			waiting++;
		}
	}
	await pruneCounters(executor, now);
	return { redacted, anonymized, still_retained: waiting };
}
