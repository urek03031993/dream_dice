import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, throttle } from '$lib/server/http/api';
import { loginSchema } from '$lib/server/http/schemas';
import { safeNext, supabaseOf } from '$lib/server/http/session';
import { signIn } from '$lib/server/domain/accounts/auth';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
	return { next: safeNext(url.searchParams.get('next')) };
};

export const actions: Actions = {
	default: async (event) => {
		const form = formObject(await event.request.formData());
		const result = await action(async () => {
			await throttle(event, 'login', event.locals.meta.ipAddress ?? undefined);
			const body = parse(loginSchema, form);
			await signIn(supabaseOf(event.locals), body);
			return null;
		});
		if (result) return { ...result, email: String(form.email ?? '') };
		redirect(303, safeNext(String(form.next ?? '')));
	}
};
