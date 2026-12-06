/**
 * Calls SvelteKit route handlers (`+server.ts` exports) directly, with a fake
 * RequestEvent: the TypeScript stand-in for DRF's force-authenticated APIClient.
 */
import type { RequestEvent } from '@sveltejs/kit';
import type { Db } from '../../src/lib/server/db/client';
import type { User } from './domain';

type Handler = (event: RequestEvent) => Promise<Response>;

export interface CallOptions {
	db: Db;
	user?: User | null;
	aal?: 'aal1' | 'aal2';
	params?: Record<string, string>;
	body?: unknown;
	form?: FormData;
	rawBody?: string;
	headers?: Record<string, string>;
	path?: string;
	method?: string;
	ip?: string;
}

export async function call(handler: Handler, options: CallOptions) {
	const url = new URL(options.path ?? '/api/v1/test', 'http://localhost');
	const headers = new Headers(options.headers ?? {});
	let body: BodyInit | undefined;
	if (options.form) body = options.form;
	else if (options.rawBody !== undefined) body = options.rawBody;
	else if (options.body !== undefined) {
		body = JSON.stringify(options.body);
		headers.set('content-type', 'application/json');
	}
	const request = new Request(url, {
		method: options.method ?? (body ? 'POST' : 'GET'),
		headers,
		body
	});
	const event = {
		request,
		url,
		params: options.params ?? {},
		locals: {
			db: options.db,
			user: options.user ?? null,
			aal: options.user ? (options.aal ?? 'aal2') : null,
			supabase: null,
			meta: {
				ipAddress: options.ip ?? '203.0.113.7',
				userAgent: 'vitest',
				requestId: crypto.randomUUID()
			}
		},
		getClientAddress: () => options.ip ?? '203.0.113.7',
		cookies: {
			get: () => undefined,
			getAll: () => [],
			set: () => {},
			delete: () => {},
			serialize: () => ''
		},
		setHeaders: () => {},
		fetch,
		route: { id: null },
		isDataRequest: false,
		isSubRequest: false,
		platform: undefined
	} as unknown as RequestEvent;
	const response = await handler(event);
	const text = await response.text();
	let json: unknown;
	try {
		json = text ? JSON.parse(text) : null;
	} catch {
		json = text;
	}
	return {
		status: response.status,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any -- assertions inspect arbitrary JSON
		json: json as any,
		headers: response.headers
	};
}
