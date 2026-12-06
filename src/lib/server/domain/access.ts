/**
 * Role checks shared by services and routes (port of Django's api/permissions).
 * Services call these too, so the panel's form actions and the JSON API enforce
 * exactly the same rules.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { PermissionDenied } from '../common/errors';
import type { Executor } from '../db/tx';
import { organizationMemberships, staffMembers, type MembershipRole } from '../db/schema';
import type { Actor } from './types';

export const RAFFLE_MANAGERS: MembershipRole[] = ['owner', 'compliance', 'campaign_operator'];
export const COMPLIANCE_REVIEWERS: MembershipRole[] = ['owner', 'compliance'];
export const AWARD_REVIEWERS: MembershipRole[] = ['owner', 'compliance', 'auditor'];
export const RESULT_OPERATORS: MembershipRole[] = ['owner', 'compliance', 'campaign_operator'];
export const FINANCE_ROLES: MembershipRole[] = ['owner', 'finance', 'compliance'];
export const LOGISTICS_ROLES: MembershipRole[] = ['owner', 'logistics', 'campaign_operator'];
export const READ_ONLY_ROLES: MembershipRole[] = [
	'owner',
	'compliance',
	'campaign_operator',
	'finance',
	'logistics',
	'auditor',
	'support'
];

export function requireActor(actor: Actor | null | undefined): Actor {
	if (!actor) throw new PermissionDenied('Authentication required.', 'not_authenticated');
	return actor;
}

export async function membershipRoles(
	executor: Executor,
	userId: string,
	organizationId: string
): Promise<MembershipRole[]> {
	const rows = await executor
		.select({ role: organizationMemberships.role })
		.from(organizationMemberships)
		.where(
			and(
				eq(organizationMemberships.userId, userId),
				eq(organizationMemberships.organizationId, organizationId),
				eq(organizationMemberships.isActive, true)
			)
		);
	return rows.map((row) => row.role);
}

export async function hasOrgRole(
	executor: Executor,
	actor: Actor | null | undefined,
	organizationId: string,
	roles: readonly MembershipRole[]
): Promise<boolean> {
	if (!actor) return false;
	const rows = await executor
		.select({ role: organizationMemberships.role })
		.from(organizationMemberships)
		.where(
			and(
				eq(organizationMemberships.userId, actor.id),
				eq(organizationMemberships.organizationId, organizationId),
				eq(organizationMemberships.isActive, true),
				inArray(organizationMemberships.role, [...roles])
			)
		)
		.limit(1);
	return rows.length > 0;
}

export async function requireOrgRole(
	executor: Executor,
	actor: Actor | null | undefined,
	organizationId: string,
	roles: readonly MembershipRole[],
	message = 'You do not have the role required for this operation.'
): Promise<Actor> {
	const who = requireActor(actor);
	if (!(await hasOrgRole(executor, who, organizationId, roles))) {
		throw new PermissionDenied(message, 'role_required');
	}
	return who;
}

export async function isStaff(executor: Executor, actor: Actor | null | undefined) {
	if (!actor) return false;
	const [row] = await executor
		.select({ isActive: staffMembers.isActive, role: staffMembers.role })
		.from(staffMembers)
		.where(eq(staffMembers.userId, actor.id));
	return row?.isActive === true ? row.role : false;
}

export async function requireStaff(
	executor: Executor,
	actor: Actor | null | undefined,
	options: { admin?: boolean } = {}
): Promise<Actor> {
	const who = requireActor(actor);
	const role = await isStaff(executor, who);
	if (!role || (options.admin && role !== 'admin')) {
		throw new PermissionDenied('Only platform staff can do this.', 'staff_required');
	}
	return who;
}

/** Organisations in which the actor holds any active role (panel menus, listings). */
export async function actorMemberships(executor: Executor, actor: Actor) {
	return executor
		.select({
			organizationId: organizationMemberships.organizationId,
			role: organizationMemberships.role
		})
		.from(organizationMemberships)
		.where(
			and(eq(organizationMemberships.userId, actor.id), eq(organizationMemberships.isActive, true))
		);
}
