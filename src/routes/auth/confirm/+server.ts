/** Email links (sign-up confirmation, password recovery) land here with a token hash. */
import { redirect } from '@sveltejs/kit';
import type { EmailOtpType } from '@supabase/supabase-js';
import type { RequestHandler } from './$types';
import { safeNext } from '$lib/server/http/session';

export const GET: RequestHandler = async ({ url, locals }) => {
	const tokenHash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type') as EmailOtpType | null;
	const code = url.searchParams.get('code');
	const next = safeNext(url.searchParams.get('next'));
	if (locals.supabase) {
		if (tokenHash && type) {
			const { error } = await locals.supabase.auth.verifyOtp({ token_hash: tokenHash, type });
			if (!error) redirect(303, next);
		} else if (code) {
			const { error } = await locals.supabase.auth.exchangeCodeForSession(code);
			if (!error) redirect(303, next);
		}
	}
	redirect(303, '/ingresar?error=enlace');
};
