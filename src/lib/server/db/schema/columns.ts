/** Column helpers shared by every domain schema. */
import { customType, numeric, timestamp, uuid } from 'drizzle-orm/pg-core';
import { getKeyring } from '../../runtime';

export const id = () => uuid().primaryKey().defaultRandom();

export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const updatedAt = () =>
	timestamp({ withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date());

/** Money: numeric(14,2), read and written as a decimal string (never a JS number). */
export const money = () => numeric({ precision: 14, scale: 2 });

/** Timestamps every mutable table carries. */
export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() });

/**
 * Text encrypted at rest with the FIELD_ENCRYPTION_KEYS keyring (AES-256-GCM).
 * Ciphertext is randomised: these columns cannot be filtered, searched or unique.
 */
export const encryptedText = customType<{ data: string; driverData: string }>({
	dataType: () => 'text',
	toDriver: (value) => (value === '' ? '' : getKeyring().encrypt(value)),
	fromDriver: (value) => (value === '' ? '' : getKeyring().decrypt(value))
});
