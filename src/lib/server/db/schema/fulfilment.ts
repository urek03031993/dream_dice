/** Prize claims, receipt verification, dispatch and delivery. */
import { char, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { encryptedText, id, timestamps } from './columns';
import { complianceDocuments } from './compliance';
import { awards } from './results';

export const fulfilmentStatus = appSchema.enum('fulfilment_status', [
	'claimed',
	'dispatched',
	'delivered'
]);

export const prizeFulfilments = appSchema.table('prize_fulfilments', {
	id: id(),
	...timestamps(),
	awardId: uuid()
		.notNull()
		.unique()
		.references(() => awards.id),
	claimantId: uuid().notNull(),
	status: fulfilmentStatus().notNull().default('claimed'),
	deliveryCountry: char({ length: 2 }).notNull(),
	// Personal data, encrypted at rest.
	recipientName: encryptedText().notNull(),
	deliveryAddress: encryptedText().notNull(),
	contactPhone: encryptedText().notNull(),
	identityDocumentId: uuid()
		.notNull()
		.references(() => complianceDocuments.id),
	/** The winner showed the original payment receipt and it matches the reconciled reference. */
	receiptVerifiedAt: timestamp({ withTimezone: true }),
	receiptVerifiedBy: uuid(),
	carrierName: varchar({ length: 128 }).notNull().default(''),
	trackingNumber: varchar({ length: 255 }).notNull().default(''),
	customsDocumentId: uuid().references(() => complianceDocuments.id),
	proofOfDeliveryDocumentId: uuid().references(() => complianceDocuments.id),
	claimedAt: timestamp({ withTimezone: true }).notNull(),
	dispatchedAt: timestamp({ withTimezone: true }),
	dispatchedBy: uuid(),
	deliveredAt: timestamp({ withTimezone: true }),
	deliveredBy: uuid()
});

export type PrizeFulfilment = typeof prizeFulfilments.$inferSelect;
