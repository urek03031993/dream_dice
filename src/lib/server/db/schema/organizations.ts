/** Operators, beneficiaries and their members' roles. Users live in Supabase `auth.users`. */
import { sql } from 'drizzle-orm';
import { boolean, char, index, text, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { appSchema } from './app';
import { id, timestamps } from './columns';

export const organizationType = appSchema.enum('organization_type', [
	'operator',
	'beneficiary',
	'logistics',
	'payment_partner'
]);
export const organizationStatus = appSchema.enum('organization_status', [
	'pending',
	'active',
	'suspended',
	'archived'
]);

export const membershipRoles = [
	'owner',
	'compliance',
	'campaign_operator',
	'finance',
	'logistics',
	'auditor',
	'support'
] as const;
export type MembershipRole = (typeof membershipRoles)[number];
export const membershipRole = appSchema.enum('membership_role', membershipRoles);

export const organizations = appSchema.table(
	'organizations',
	{
		id: id(),
		...timestamps(),
		createdBy: uuid(),
		updatedBy: uuid(),
		legalName: varchar({ length: 255 }).notNull(),
		tradeName: varchar({ length: 255 }).notNull().default(''),
		organizationType: organizationType().notNull(),
		status: organizationStatus().notNull().default('pending'),
		countryCode: char({ length: 2 }).notNull().default('UY'),
		taxIdentifier: varchar({ length: 32 }).notNull().default(''),
		legalAddress: text().notNull(),
		contactEmail: varchar({ length: 254 }).notNull(),
		contactPhone: varchar({ length: 64 }).notNull().default('')
	},
	(table) => [
		uniqueIndex('uq_organization_country_tax_identifier')
			.on(table.countryCode, table.taxIdentifier)
			.where(sql`${table.taxIdentifier} <> ''`),
		index().on(table.organizationType, table.status)
	]
);

export const organizationMemberships = appSchema.table(
	'organization_memberships',
	{
		id: id(),
		...timestamps(),
		createdBy: uuid(),
		updatedBy: uuid(),
		organizationId: uuid()
			.notNull()
			.references(() => organizations.id),
		userId: uuid().notNull(),
		role: membershipRole().notNull(),
		isActive: boolean().notNull().default(true)
	},
	(table) => [
		uniqueIndex('uq_organization_membership_role').on(
			table.organizationId,
			table.userId,
			table.role
		),
		index().on(table.organizationId, table.isActive),
		index().on(table.userId, table.isActive)
	]
);

/** Platform staff (replaces Django's is_staff): KYC review, account status, reconciliation. */
export const staffRole = appSchema.enum('staff_role', ['admin', 'staff']);

export const staffMembers = appSchema.table('staff_members', {
	userId: uuid().primaryKey(),
	...timestamps(),
	role: staffRole().notNull().default('staff'),
	isActive: boolean().notNull().default(true),
	createdBy: uuid()
});

export type Organization = typeof organizations.$inferSelect;
export type OrganizationMembership = typeof organizationMemberships.$inferSelect;
export type StaffMember = typeof staffMembers.$inferSelect;
