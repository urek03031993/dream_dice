// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Db } from '$lib/server/db/client';
import type { Actor, RequestMeta } from '$lib/server/domain/types';

declare global {
	namespace App {
		interface Locals {
			/** Per-request Supabase client bound to the auth cookies (null when Supabase is not configured). */
			supabase: SupabaseClient | null;
			/** Verified with getUser(); null when anonymous. */
			user: (Actor & { email: string }) | null;
			/** Authenticator assurance level of the session: aal2 after a TOTP step. */
			aal: 'aal1' | 'aal2' | null;
			db: Db;
			meta: RequestMeta;
		}
		interface Error {
			code?: string;
		}
	}
}

export {};
