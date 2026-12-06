import type { Actions } from './$types';
import { action, formObject, requireUser } from '$lib/server/http/api';
import { supabaseOf } from '$lib/server/http/session';
import { updatePassword } from '$lib/server/domain/accounts/auth';

export const actions: Actions = {
	default: async ({ request, locals }) => {
		requireUser(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			await updatePassword(supabaseOf(locals), String(raw.password ?? ''));
			return { success: 'Contraseña actualizada.' };
		});
	}
};
