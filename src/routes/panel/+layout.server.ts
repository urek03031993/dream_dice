import { error, redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { requireLogin } from '$lib/server/http/session';
import { actorMemberships, isStaff } from '$lib/server/domain/access';
import { getConfig } from '$lib/server/runtime';
import { organizations } from '$lib/server/db/schema';
import { inArray } from 'drizzle-orm';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	const user = requireLogin(locals, url);
	const staffRole = await isStaff(locals.db, user);
	const memberships = await actorMemberships(locals.db, user);
	if (!staffRole && memberships.length === 0)
		error(403, 'El panel es solo para el equipo y los operadores.');
	const mfaOk = !getConfig().mfaEnforced || locals.aal === 'aal2';
	if (!mfaOk && url.pathname !== '/panel/seguridad') redirect(303, '/panel/seguridad');
	const orgIds = [...new Set(memberships.map((m) => m.organizationId))];
	const orgs = orgIds.length
		? await locals.db
				.select({
					id: organizations.id,
					name: organizations.legalName,
					type: organizations.organizationType
				})
				.from(organizations)
				.where(inArray(organizations.id, orgIds))
		: [];
	return {
		staffRole: staffRole || null,
		memberships: memberships.map((m) => ({
			...m,
			organization: orgs.find((o) => o.id === m.organizationId)?.name ?? ''
		})),
		roles: [...new Set(memberships.map((m) => m.role))],
		mfaOk
	};
};
