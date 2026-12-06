import { redirect } from '@sveltejs/kit';
import type { Actions } from './$types';
import { action, formObject, parse, requireUser } from '$lib/server/http/api';
import { consentSchema } from '$lib/server/http/schemas';
import {
	recordConsent,
	requestErasure,
	updateContactDetails
} from '$lib/server/domain/accounts/service';
import { banUser } from '$lib/server/domain/accounts/auth';
import { isStaff } from '$lib/server/domain/access';

export const actions: Actions = {
	consent: async ({ request, locals }) => {
		const user = requireUser(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const body = parse(consentSchema, raw);
			await recordConsent(locals.db, {
				user,
				termsVersion: body.terms_version,
				privacyVersion: body.privacy_version,
				marketingConsent: body.marketing_consent
			});
			return { success: 'Preferencias guardadas.' };
		});
	},
	contact: async ({ request, locals }) => {
		const user = requireUser(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await updateContactDetails(locals.db, {
				user,
				fullName: String(raw.full_name ?? ''),
				phone: String(raw.phone ?? '')
			});
			return { success: 'Datos actualizados.' };
		});
	},
	erase: async ({ request, locals }) => {
		const user = requireUser(locals);
		const raw = formObject(await request.formData());
		if (raw.confirm !== 'CERRAR') return { message: 'Escribí CERRAR para confirmar.' };
		const result = await action(async () => {
			await requestErasure(locals.db, { user, isStaff: !!(await isStaff(locals.db, user)) });
			try {
				await banUser(user.id);
			} catch (error) {
				console.error('Ban failed after erasure request:', (error as Error).message);
			}
			await locals.supabase?.auth.signOut();
			return null;
		});
		if (result) return result;
		redirect(303, '/');
	}
};
