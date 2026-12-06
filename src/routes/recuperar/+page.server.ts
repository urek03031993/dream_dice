import type { Actions } from './$types';
import { z } from 'zod';
import { action, formObject, parse, throttle } from '$lib/server/http/api';
import { supabaseOf } from '$lib/server/http/session';
import { sendPasswordReset } from '$lib/server/domain/accounts/auth';
import { getConfig } from '$lib/server/runtime';

export const actions: Actions = {
	default: async (event) =>
		action(async () => {
			await throttle(event, 'login', event.locals.meta.ipAddress ?? undefined);
			const { email } = parse(
				z.object({ email: z.email() }),
				formObject(await event.request.formData())
			);
			await sendPasswordReset(
				supabaseOf(event.locals),
				email,
				`${getConfig().publicBaseUrl}/auth/confirm?next=/cuenta/nueva-clave`
			);
			return {
				success:
					'Si el email tiene una cuenta, te enviamos un enlace para crear una nueva contraseña.'
			};
		})
};
