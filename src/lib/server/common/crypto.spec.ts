import { describe, expect, it } from 'vitest';
import { createKeyring, generateKey, KeyringError } from './crypto';

describe('AES-256-GCM keyring', () => {
	const oldKey = generateKey();
	const newKey = generateKey();

	it('round-trips and randomises the ciphertext', () => {
		const ring = createKeyring([newKey]);
		const a = ring.encrypt('4.123.456-7');
		const b = ring.encrypt('4.123.456-7');
		expect(a).not.toBe(b);
		expect(a).not.toContain('4.123.456-7');
		expect(ring.decrypt(a)).toBe('4.123.456-7');
	});

	it('the first key encrypts and every key decrypts (rotation)', () => {
		const before = createKeyring([oldKey]).encrypt('secret');
		const rotated = createKeyring([newKey, oldKey]);
		expect(rotated.decrypt(before)).toBe('secret');
		expect(createKeyring([newKey]).decrypt(rotated.encrypt('x'))).toBe('x');
	});

	it('refuses a value no key can decrypt, and tampered ciphertext', () => {
		const value = createKeyring([oldKey]).encrypt('secret');
		expect(() => createKeyring([newKey]).decrypt(value)).toThrow(KeyringError);
		const parts = value.split('.');
		parts[4] = Buffer.from('tampered').toString('base64url');
		expect(() => createKeyring([oldKey]).decrypt(parts.join('.'))).toThrow(/authentication/);
	});

	it('rejects keys of the wrong size without echoing them', () => {
		expect(() => createKeyring(['c2hvcnQ='])).toThrow(/#1 must be 32 bytes/);
		expect(() => createKeyring(['c2hvcnQ='])).not.toThrow(/c2hvcnQ/);
	});

	it('blind index is deterministic per key', () => {
		const ring = createKeyring([newKey]);
		expect(ring.blindIndex('41234567')).toBe(ring.blindIndex('41234567'));
		expect(ring.blindIndex('41234567')).not.toBe(createKeyring([oldKey]).blindIndex('41234567'));
	});
});
