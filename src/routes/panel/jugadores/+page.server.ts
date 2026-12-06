import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, requireMfa } from '$lib/server/http/api';
import { accountStatusSchema, reviewSchema } from '$lib/server/http/schemas';
import { requireStaff } from '$lib/server/domain/access';
import { pendingKyc, reviewKyc, setAccountStatus } from '$lib/server/domain/accounts/service';
import { findProfileByEmail } from '$lib/server/domain/panel';
import { documentById } from '$lib/server/domain/fulfilment/service';
import { getFileStore } from '$lib/server/supabase/storage';
import { NotFound } from '$lib/server/common/errors';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = requireMfa(locals);
	await requireStaff(locals.db, actor);
	const email = url.searchParams.get('email');
	const found = email ? await findProfileByEmail(locals.db, email) : null;
	return {
		pending: await Promise.all(
			(await pendingKyc(locals.db)).map(async (p) => {
				const doc = p.identityDocumentId
					? await documentById(locals.db, p.identityDocumentId)
					: null;
				return {
					id: p.id,
					email: p.email,
					name: p.fullName,
					dob: p.dateOfBirth,
					type: p.identityDocumentType,
					number: p.identityDocumentNumber,
					submittedAt: p.kycSubmittedAt?.toISOString() ?? null,
					docUrl: doc ? await getFileStore().signedUrl(doc.storageKey) : null,
					mine: p.userId === actor.id
				};
			})
		),
		search: email,
		found: found && {
			id: found.id,
			email: found.email,
			name: found.fullName,
			accountStatus: found.accountStatus,
			kycStatus: found.kycStatus,
			reason: found.statusReason
		}
	};
};

export const actions: Actions = {
	review: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await requireStaff(locals.db, actor);
			const b = parse(reviewSchema, raw);
			await reviewKyc(locals.db, {
				profileId: String(raw.profile_id),
				reviewer: actor,
				approve: b.approve,
				reason: b.reason
			});
			return { success: b.approve ? 'Identidad verificada.' : 'Verificación rechazada.' };
		});
	},
	status: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await requireStaff(locals.db, actor);
			const b = parse(accountStatusSchema, raw);
			if (!raw.profile_id) throw new NotFound('Jugador no encontrado.');
			await setAccountStatus(locals.db, {
				profileId: String(raw.profile_id),
				actor,
				status: b.status,
				reason: b.reason
			});
			return { success: b.status === 'frozen' ? 'Cuenta suspendida.' : 'Cuenta reactivada.' };
		});
	}
};
