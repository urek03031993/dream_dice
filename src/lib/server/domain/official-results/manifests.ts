/** Write-once eligibility manifests and their integrity check (port of `manifests.py`). */
import { Conflict } from '../../common/errors';
import { canonicalJson, sha256Hex } from '../../common/hashing';
import type { EligibilityManifest } from '../../db/schema';
import { getFileStore } from '../../supabase/storage';

export function buildManifest(raffleId: string, numbers: string[]): string {
	return canonicalJson({ raffle_id: raffleId, tickets: [...numbers].sort() });
}

/**
 * Stores the manifest once; returns its storage key and SHA-256. The content
 * hash is part of the path, so a retried close (after a rolled-back transaction)
 * finds the identical file instead of failing.
 */
export async function writeManifest(
	raffleId: string,
	numbers: string[]
): Promise<{ storageKey: string; sha256: string }> {
	const content = buildManifest(raffleId, numbers);
	const sha256 = sha256Hex(content);
	const path = `${raffleId}/${sha256}.json`;
	const store = getFileStore();
	try {
		const stored = await store.put(
			'manifests',
			path,
			new TextEncoder().encode(content),
			'application/json'
		);
		return { storageKey: stored.storageKey, sha256 };
	} catch (error) {
		if (!(error instanceof Conflict)) throw error;
		const existing = await store.get(`manifests/${path}`);
		if (sha256Hex(existing) !== sha256) {
			throw new Conflict('An eligibility manifest already exists for this raffle.');
		}
		return { storageKey: `manifests/${path}`, sha256 };
	}
}

/** Reads the stored manifest and refuses it unless its hash still matches. */
export async function loadVerifiedManifest(manifest: EligibilityManifest): Promise<string[]> {
	let bytes: Uint8Array;
	try {
		bytes = await getFileStore().get(manifest.storageKey);
	} catch {
		throw new Conflict('The eligibility manifest file is missing.');
	}
	if (sha256Hex(bytes) !== manifest.sha256) {
		throw new Conflict('The eligibility manifest failed its integrity check.');
	}
	const data = JSON.parse(new TextDecoder().decode(bytes)) as {
		raffle_id?: string;
		tickets?: string[];
	};
	if (data.raffle_id !== manifest.raffleId) {
		throw new Conflict('The eligibility manifest belongs to another raffle.');
	}
	return data.tickets ?? [];
}
