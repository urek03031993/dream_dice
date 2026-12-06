/** Helpers for cookie-session pages (account area, auth pages, panel). */
import { redirect } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ValidationError } from '../common/errors';

export function supabaseOf(locals: App.Locals): SupabaseClient {
	if (!locals.supabase) {
		throw new ValidationError('El inicio de sesión no está configurado en este entorno.');
	}
	return locals.supabase;
}

/** Only same-site relative paths are accepted as a post-login destination. */
export function safeNext(value: string | null | undefined, fallback = '/cuenta'): string {
	return value && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}

export function requireLogin(locals: App.Locals, url: URL) {
	if (!locals.user)
		redirect(303, `/ingresar?next=${encodeURIComponent(url.pathname + url.search)}`);
	return locals.user;
}
