import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { canonicalHash, canonicalJson, sha256Hex } from './hashing';

describe('canonicalJson (Django CanonicalJsonTests)', () => {
	it('is independent of key order', () => {
		expect(canonicalJson({ b: 1, a: [1, 2] })).toBe(canonicalJson({ a: [1, 2], b: 1 }));
	});

	it('is compact', () => {
		expect(canonicalJson({ a: 1, b: 2 })).toBe('{"a":1,"b":2}');
	});

	it('sorts nested keys and serialises dates and decimals as strings', () => {
		const at = new Date('2026-11-14T12:00:00.000Z');
		expect(canonicalJson({ z: { y: 1, x: at }, a: new Decimal('10.50') })).toBe(
			'{"a":"10.5","z":{"x":"2026-11-14T12:00:00.000Z","y":1}}'
		);
	});

	it('drops undefined values and refuses non-finite numbers', () => {
		expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
		expect(() => canonicalJson({ a: Number.NaN })).toThrow(/not finite/);
	});
});

describe('sha256Hex', () => {
	it('hashes the empty string to the known digest', () => {
		expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
	});

	it('canonicalHash equals sha256 of the canonical JSON', () => {
		expect(canonicalHash({ b: 1, a: 2 })).toBe(sha256Hex('{"a":2,"b":1}'));
	});
});
