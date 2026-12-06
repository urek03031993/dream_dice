/** Organisations, memberships and platform staff. */
import { and, asc, eq } from 'drizzle-orm';
import { Conflict, NotFound, ValidationError } from '../../common/errors';
import { inTransaction, lockForUpdate, type Executor } from '../../db/tx';
import {
	membershipRoles,
	organizationMemberships,
	organizations,
	playerProfiles,
	staffMembers,
	type MembershipRole,
	type Organization
} from '../../db/schema';
import { requireOrgRole, requireStaff } from '../access';
import { recordEvent } from '../audit/service';
import type { Actor } from '../types';

export interface OrganizationInput {
	legalName: string;
	tradeName?: string;
	organizationType: 'operator' | 'beneficiary' | 'logistics' | 'payment_partner';
	countryCode?: string;
	taxIdentifier?: string;
	legalAddress: string;
	contactEmail: string;
	contactPhone?: string;
	status?: 'pending' | 'active';
}

export async function createOrganization(
	executor: Executor,
	input: OrganizationInput & { actor: Actor | null; skipStaffCheck?: boolean }
): Promise<Organization> {
	if (input.taxIdentifier && !/^[A-Za-z0-9.\-/]+$/.test(input.taxIdentifier)) {
		throw new ValidationError('Invalid tax identifier.', { tax_identifier: 'invalid' });
	}
	return inTransaction(executor, async (tx) => {
		if (!input.skipStaffCheck) await requireStaff(tx, input.actor, { admin: true });
		const [organization] = await tx
			.insert(organizations)
			.values({
				legalName: input.legalName.trim(),
				tradeName: input.tradeName?.trim() ?? '',
				organizationType: input.organizationType,
				status: input.status ?? 'active',
				countryCode: (input.countryCode ?? 'UY').toUpperCase(),
				taxIdentifier: input.taxIdentifier ?? '',
				legalAddress: input.legalAddress,
				contactEmail: input.contactEmail,
				contactPhone: input.contactPhone ?? '',
				createdBy: input.actor?.id ?? null
			})
			.onConflictDoNothing()
			.returning();
		if (!organization) {
			throw new Conflict('An organisation with that tax identifier already exists.');
		}
		await recordEvent(tx, {
			action: 'organization.created',
			targetType: 'organization',
			targetId: organization.id,
			organizationId: organization.id,
			actor: input.actor,
			payload: { legal_name: organization.legalName, type: organization.organizationType }
		});
		return organization;
	});
}

export async function listOrganizations(executor: Executor) {
	return executor.select().from(organizations).orderBy(asc(organizations.legalName));
}

export async function getOrganization(executor: Executor, id: string) {
	const [row] = await executor.select().from(organizations).where(eq(organizations.id, id));
	if (!row) throw new NotFound('Organisation not found.');
	return row;
}

/** Owners manage their organisation's members; platform admins can bootstrap any. */
async function requireMemberManager(tx: Executor, actor: Actor | null, organizationId: string) {
	try {
		return await requireOrgRole(tx, actor, organizationId, ['owner']);
	} catch (error) {
		return requireStaff(tx, actor, { admin: true }).catch(() => {
			throw error;
		});
	}
}

export async function addMember(
	executor: Executor,
	input: {
		actor: Actor | null;
		organizationId: string;
		userId: string;
		role: MembershipRole;
		skipPermissionCheck?: boolean;
	}
) {
	if (!membershipRoles.includes(input.role)) {
		throw new ValidationError('Unknown role.', { role: 'invalid' });
	}
	return inTransaction(executor, async (tx) => {
		if (!input.skipPermissionCheck)
			await requireMemberManager(tx, input.actor, input.organizationId);
		await getOrganization(tx, input.organizationId);
		const [membership] = await tx
			.insert(organizationMemberships)
			.values({
				organizationId: input.organizationId,
				userId: input.userId,
				role: input.role,
				createdBy: input.actor?.id ?? null
			})
			.onConflictDoUpdate({
				target: [
					organizationMemberships.organizationId,
					organizationMemberships.userId,
					organizationMemberships.role
				],
				set: { isActive: true, updatedBy: input.actor?.id ?? null }
			})
			.returning();
		await recordEvent(tx, {
			action: 'organization.member_added',
			targetType: 'organization_membership',
			targetId: membership.id,
			organizationId: input.organizationId,
			actor: input.actor,
			payload: { user_id: input.userId, role: input.role }
		});
		return membership;
	});
}

export async function setMemberActive(
	executor: Executor,
	input: { actor: Actor; membershipId: string; isActive: boolean }
) {
	return inTransaction(executor, async (tx) => {
		const membership = await lockForUpdate(tx, organizationMemberships, input.membershipId);
		if (!membership) throw new NotFound('Membership not found.');
		await requireMemberManager(tx, input.actor, membership.organizationId);
		if (!input.isActive && membership.role === 'owner') {
			const owners = await tx
				.select({ id: organizationMemberships.id })
				.from(organizationMemberships)
				.where(
					and(
						eq(organizationMemberships.organizationId, membership.organizationId),
						eq(organizationMemberships.role, 'owner'),
						eq(organizationMemberships.isActive, true)
					)
				);
			if (owners.length <= 1) throw new Conflict('An organisation needs at least one owner.');
		}
		const [updated] = await tx
			.update(organizationMemberships)
			.set({ isActive: input.isActive, updatedBy: input.actor.id })
			.where(eq(organizationMemberships.id, membership.id))
			.returning();
		await recordEvent(tx, {
			action: input.isActive ? 'organization.member_activated' : 'organization.member_deactivated',
			targetType: 'organization_membership',
			targetId: membership.id,
			organizationId: membership.organizationId,
			actor: input.actor,
			payload: { user_id: membership.userId, role: membership.role }
		});
		return updated;
	});
}

export async function listMembers(executor: Executor, organizationId: string) {
	return executor
		.select({
			id: organizationMemberships.id,
			userId: organizationMemberships.userId,
			role: organizationMemberships.role,
			isActive: organizationMemberships.isActive,
			createdAt: organizationMemberships.createdAt,
			email: playerProfiles.email,
			fullName: playerProfiles.fullName
		})
		.from(organizationMemberships)
		.leftJoin(playerProfiles, eq(playerProfiles.userId, organizationMemberships.userId))
		.where(eq(organizationMemberships.organizationId, organizationId))
		.orderBy(asc(organizationMemberships.role));
}

export async function upsertStaffMember(
	executor: Executor,
	input: { userId: string; role: 'admin' | 'staff'; actor: Actor | null }
) {
	return inTransaction(executor, async (tx) => {
		const [staff] = await tx
			.insert(staffMembers)
			.values({ userId: input.userId, role: input.role, createdBy: input.actor?.id ?? null })
			.onConflictDoUpdate({
				target: staffMembers.userId,
				set: { role: input.role, isActive: true }
			})
			.returning();
		await recordEvent(tx, {
			action: 'staff.granted',
			targetType: 'staff_member',
			targetId: input.userId,
			actor: input.actor,
			actorType: input.actor ? 'user' : 'system',
			payload: { role: input.role }
		});
		return staff;
	});
}
