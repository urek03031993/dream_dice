import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { z } from 'zod';
import { action, formObject, parse, requireUser } from '$lib/server/http/api';
import { supabaseOf } from '$lib/server/http/session';
import { enrollTotp, listTotpFactors, verifyTotp } from '$lib/server/domain/accounts/auth';

export const load: PageServerLoad = async ({ locals }) => {
	requireUser(locals);
	const factors = locals.supabase ? await listTotpFactors(locals.supabase) : [];
	return { enrolled: factors.some((f) => f.status === 'verified'), aal: locals.aal };
};

export const actions: Actions = {
	enroll: async ({ locals }) => {
		requireUser(locals);
		return action(async () => ({ enrollment: await enrollTotp(supabaseOf(locals)) }));
	},
	verify: async ({ request, locals }) => {
		requireUser(locals);
		const raw = formObject(await request.formData());
		const result = await action(async () => {
			const body = parse(
				z.object({
					code: z.string().regex(/^\d{6}$/, 'Seis dígitos.'),
					factor_id: z.string().optional()
				}),
				raw
			);
			await verifyTotp(supabaseOf(locals), {
				factorId: body.factor_id || undefined,
				code: body.code
			});
			return null;
		});
		if (result) return result;
		redirect(303, '/panel');
	}
};
