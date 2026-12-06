/**
 * Supabase clients.
 *
 * - `createRequestClient`: per request, bound to the SvelteKit cookies
 *   (`@supabase/ssr`). Used for sign-up, sign-in, sign-out and MFA.
 * - `getAdminClient`: service-role client, server only. Used to look users up,
 *   ban them on erasure and create staff. Never exposed to the browser.
 */
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Cookies } from '@sveltejs/kit';
import { getConfig } from '../runtime';

export class SupabaseNotConfigured extends Error {
	constructor(what: string) {
		super(`${what} is not configured. See .env.example.`);
		this.name = 'SupabaseNotConfigured';
	}
}

function publicSettings() {
	const { url, publishableKey } = getConfig().supabase;
	if (!url || !publishableKey) {
		throw new SupabaseNotConfigured('PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_PUBLISHABLE_KEY');
	}
	return { url, publishableKey };
}

export function createRequestClient(
	cookies: Cookies,
	setHeaders: (headers: Record<string, string>) => void
): SupabaseClient {
	const { url, publishableKey } = publicSettings();
	return createServerClient(url, publishableKey, {
		cookies: {
			getAll: () => cookies.getAll(),
			setAll: (cookiesToSet, headers) => {
				for (const { name, value, options } of cookiesToSet) {
					cookies.set(name, value, { ...options, path: '/' });
				}
				// Auth responses must never be cached by a CDN.
				try {
					setHeaders(headers);
				} catch {
					// Headers were already set for this response; cookies still apply.
				}
			}
		}
	});
}

/** A stateless client for bearer-token API calls (no cookies). */
export function createTokenClient(): SupabaseClient {
	const { url, publishableKey } = publicSettings();
	return createClient(url, publishableKey, {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
	});
}

let admin: SupabaseClient | undefined;

export function getAdminClient(): SupabaseClient {
	if (admin) return admin;
	const { url, serviceRoleKey } = getConfig().supabase;
	if (!url || !serviceRoleKey) {
		throw new SupabaseNotConfigured('SUPABASE_SERVICE_ROLE_KEY');
	}
	admin = createClient(url, serviceRoleKey, {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
	});
	return admin;
}

/** Reads the (already verified) claims of an access token. */
export function decodeAccessToken(token: string): Record<string, unknown> {
	const [, payload] = token.split('.');
	if (!payload) return {};
	try {
		return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
			string,
			unknown
		>;
	} catch {
		return {};
	}
}
