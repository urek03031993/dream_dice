/**
 * Per-request setup: configuration, database, Supabase session and request
 * metadata. Identity is always verified with `getUser()` (a call to Supabase
 * Auth), never trusted from the cookie alone.
 */
import { randomUUID } from 'node:crypto';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { parseConfig } from '$lib/server/config';
import { getDb } from '$lib/server/db';
import { setConfig } from '$lib/server/runtime';
import {
	createRequestClient,
	createTokenClient,
	decodeAccessToken
} from '$lib/server/supabase/clients';

export const init: ServerInit = () => {
	setConfig(parseConfig({ ...publicEnv, ...env }));
};

function supabaseConfigured() {
	return !!(publicEnv.PUBLIC_SUPABASE_URL && publicEnv.PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.db = getDb();
	event.locals.meta = {
		requestId: randomUUID(),
		ipAddress: safeClientAddress(event.getClientAddress),
		userAgent: (event.request.headers.get('user-agent') ?? '').slice(0, 1024)
	};
	event.locals.user = null;
	event.locals.aal = null;
	event.locals.supabase = null;

	if (supabaseConfigured()) {
		const bearer = event.request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
		if (bearer && event.url.pathname.startsWith('/api/')) {
			// API callers authenticate with an access token instead of cookies.
			const client = createTokenClient();
			const { data } = await client.auth.getUser(bearer);
			if (data.user) {
				event.locals.user = { id: data.user.id, email: data.user.email ?? '' };
				event.locals.aal = decodeAccessToken(bearer).aal === 'aal2' ? 'aal2' : 'aal1';
			}
		} else {
			const supabase = createRequestClient(event.cookies, event.setHeaders);
			event.locals.supabase = supabase;
			const { data } = await supabase.auth.getUser();
			if (data.user) {
				event.locals.user = { id: data.user.id, email: data.user.email ?? '' };
				const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
				event.locals.aal = level?.currentLevel === 'aal2' ? 'aal2' : 'aal1';
			}
		}
	}

	const response = await resolve(event, {
		filterSerializedResponseHeaders: (name) =>
			name === 'content-range' || name === 'x-supabase-api-version'
	});
	response.headers.set('X-Request-Id', event.locals.meta.requestId ?? '');
	if (event.url.pathname.startsWith('/panel') || event.url.pathname.startsWith('/cuenta')) {
		response.headers.set('Cache-Control', 'private, no-store');
	}
	return response;
};

function safeClientAddress(get: () => string): string | null {
	try {
		return get();
	} catch {
		return null;
	}
}

export const handleError: HandleServerError = ({ error, event, status, message }) => {
	// Unexpected errors are logged with the request id and hidden from the client.
	if (status >= 500) {
		console.error(`[${event.locals.meta?.requestId ?? '-'}]`, error);
	}
	return { message: status >= 500 ? 'Error interno. Intentá de nuevo más tarde.' : message };
};
