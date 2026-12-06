import { redirect } from '@sveltejs/kit';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const code = String((await request.formData()).get('code') ?? '').trim();
		if (!code) return { message: 'Pegá el código de tu boleta.' };
		redirect(303, `/verificar/${encodeURIComponent(code)}`);
	}
};
