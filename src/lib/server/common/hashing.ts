/**
 * Canonical hashing, shared by every digest in the system: audit events, the
 * eligibility manifest, the raffle's frozen config, draw rules, official results
 * and award payloads. Same contract as Django's `canonical_json` + `sha256_hex`:
 * keys sorted at every level, no whitespace.
 */
import { createHash } from 'node:crypto';

export type Canonicalizable = unknown;

function normalize(value: unknown, path: string): unknown {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) throw new TypeError(`canonicalJson: ${path} is not finite.`);
		return value;
	}
	if (typeof value === 'bigint') return value.toString();
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) return value.map((item, index) => normalize(item, `${path}[${index}]`));
	if (typeof value === 'object') {
		// Objects with their own JSON form (decimal.js, Date-likes) serialise through it.
		const withJson = value as { toJSON?: () => unknown };
		if (typeof withJson.toJSON === 'function') return normalize(withJson.toJSON(), path);
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(value).sort()) {
			const item = (value as Record<string, unknown>)[key];
			if (item === undefined) continue;
			out[key] = normalize(item, `${path}.${key}`);
		}
		return out;
	}
	throw new TypeError(`canonicalJson: ${path} has unsupported type ${typeof value}.`);
}

/** Deterministic JSON: sorted keys, compact separators, dates as ISO strings. */
export function canonicalJson(data: Canonicalizable): string {
	return JSON.stringify(normalize(data, '$'));
}

export function sha256Hex(input: string | Uint8Array): string {
	return createHash('sha256').update(input).digest('hex');
}

export function canonicalHash(data: Canonicalizable): string {
	return sha256Hex(canonicalJson(data));
}
