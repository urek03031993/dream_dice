/**
 * Field encryption for personal data at rest: AES-256-GCM with a keyring.
 * The first key encrypts; every key decrypts, so keys can be rotated by putting
 * a new key first and keeping the old ones until data is re-encrypted.
 *
 * Ciphertext format: `v1.<keyId>.<iv>.<tag>.<data>` (base64url parts). The key id
 * is the first 8 hex chars of SHA-256(key), so decryption picks the key directly.
 * Ciphertext is randomised: encrypted columns cannot be filtered or searched.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

export class KeyringError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'KeyringError';
	}
}

interface Key {
	id: string;
	bytes: Buffer;
}

export interface Keyring {
	encrypt(plaintext: string): string;
	decrypt(ciphertext: string): string;
	/**
	 * Deterministic keyed hash (HMAC-SHA256) for matching encrypted values, e.g. a
	 * receipt's national ID against KYC data. Derived from the primary key, so
	 * rotating the primary key means recomputing stored indexes.
	 */
	blindIndex(value: string): string;
}

function keyId(bytes: Buffer): string {
	return createHash('sha256').update(bytes).digest('hex').slice(0, 8);
}

/** Parses base64 (or base64url) 32-byte keys. Never echoes a key in an error. */
export function parseKeys(encoded: readonly string[]): Key[] {
	return encoded.map((value, index) => {
		const bytes = Buffer.from(value.trim(), 'base64');
		if (bytes.length !== 32) {
			throw new KeyringError(`Encryption key #${index + 1} must be 32 bytes, base64 encoded.`);
		}
		return { id: keyId(bytes), bytes };
	});
}

export function createKeyring(encodedKeys: readonly string[]): Keyring {
	const keys = parseKeys(encodedKeys);
	if (keys.length === 0) throw new KeyringError('At least one encryption key is required.');
	const [primary] = keys;
	const byId = new Map(keys.map((key) => [key.id, key]));

	const indexKey = createHash('sha256').update(primary.bytes).update('blind-index').digest();

	return {
		blindIndex(value) {
			return createHmac('sha256', indexKey).update(value).digest('hex');
		},
		encrypt(plaintext) {
			const iv = randomBytes(12);
			const cipher = createCipheriv('aes-256-gcm', primary.bytes, iv);
			const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
			const tag = cipher.getAuthTag();
			return ['v1', primary.id, iv, tag, data]
				.map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
				.join('.');
		},
		decrypt(ciphertext) {
			const parts = ciphertext.split('.');
			if (parts.length !== 5 || parts[0] !== 'v1') {
				throw new KeyringError('Unrecognised ciphertext format.');
			}
			const [, id, iv, tag, data] = parts;
			const key = byId.get(id);
			if (!key) throw new KeyringError('No key in FIELD_ENCRYPTION_KEYS can decrypt this value.');
			try {
				const decipher = createDecipheriv('aes-256-gcm', key.bytes, Buffer.from(iv, 'base64url'));
				decipher.setAuthTag(Buffer.from(tag, 'base64url'));
				return Buffer.concat([
					decipher.update(Buffer.from(data, 'base64url')),
					decipher.final()
				]).toString('utf8');
			} catch {
				throw new KeyringError('Ciphertext failed authentication.');
			}
		}
	};
}

/** A fresh random key, base64 encoded, for `.env` (see `pnpm ops:generate-key`). */
export function generateKey(): string {
	return randomBytes(32).toString('base64');
}
