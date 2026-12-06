import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { action, formObject, parse, requireMfa } from '$lib/server/http/api';
import { isStaff } from '$lib/server/domain/access';
import {
	addMember,
	createOrganization,
	listMembers,
	listOrganizations,
	setMemberActive
} from '$lib/server/domain/organizations/service';
import { findProfileByEmail } from '$lib/server/domain/panel';
import { findUserByEmail } from '$lib/server/domain/accounts/auth';
import { membershipRoles } from '$lib/server/db/schema';
import { NotFound } from '$lib/server/common/errors';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = requireMfa(locals);
	const admin = (await isStaff(locals.db, actor)) === 'admin';
	const orgs = await listOrganizations(locals.db);
	const visible = [];
	for (const org of orgs) {
		const members = await listMembers(locals.db, org.id);
		const owner = members.some((m) => m.userId === actor.id && m.role === 'owner' && m.isActive);
		if (admin || owner)
			visible.push({
				id: org.id,
				name: org.legalName,
				type: org.organizationType,
				status: org.status,
				members: members.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }))
			});
	}
	return { organizations: visible, admin, roles: [...membershipRoles] };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(
				z.object({
					legal_name: z.string().trim().min(2),
					organization_type: z.enum(['operator', 'beneficiary', 'logistics', 'payment_partner']),
					tax_identifier: z.string().optional().default(''),
					legal_address: z.string().trim().min(3),
					contact_email: z.email()
				}),
				raw
			);
			await createOrganization(locals.db, {
				actor,
				legalName: b.legal_name,
				organizationType: b.organization_type,
				taxIdentifier: b.tax_identifier,
				legalAddress: b.legal_address,
				contactEmail: b.contact_email
			});
			return { success: 'Organización creada.' };
		});
	},
	member: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(
				z.object({ organization_id: z.uuid(), email: z.email(), role: z.enum(membershipRoles) }),
				raw
			);
			const profile = await findProfileByEmail(locals.db, b.email);
			const userId = profile?.userId ?? (await findUserByEmail(b.email).catch(() => null))?.id;
			if (!userId)
				throw new NotFound('No hay una cuenta con ese email. Pedile que se registre primero.');
			await addMember(locals.db, {
				actor,
				organizationId: b.organization_id,
				userId,
				role: b.role
			});
			return { success: 'Miembro agregado.' };
		});
	},
	toggle: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await setMemberActive(locals.db, {
				actor,
				membershipId: String(raw.membership_id),
				isActive: raw.active === 'true'
			});
			return { success: 'Membresía actualizada.' };
		});
	}
};
