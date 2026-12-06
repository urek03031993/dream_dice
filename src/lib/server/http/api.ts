/**
 * Thin-route helpers shared by the JSON API and form actions: authentication
 * guards, MFA (aal2) gating, rate limiting, Zod input parsing and mapping
 * domain errors to HTTP responses.
 */
import { fail, json, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
	DomainError,
	NotAuthenticated,
	PermissionDenied,
	TooManyRequests,
	ValidationError,
	toErrorResponse
} from '../common/errors';
import { getConfig } from '../runtime';
import { requireStaff } from '../domain/access';
import type { Actor } from '../domain/types';
import { hit, type RateScope } from './rate-limit';

type Locals = App.Locals;

export function requireUser(locals: Locals): Actor & { email: string } {
	if (!locals.user) throw new NotAuthenticated();
	return locals.user;
}

/** Staff and operator surfaces require a session stepped up with TOTP (Django's RequiresMfa). */
export function requireMfa(locals: Locals): Actor & { email: string } {
	const user = requireUser(locals);
	if (getConfig().mfaEnforced && locals.aal !== 'aal2') {
		throw new PermissionDenied(
			'This operation requires a session authenticated with MFA.',
			'mfa_required'
		);
	}
	return user;
}

export async function requireStaffMfa(locals: Locals, options: { admin?: boolean } = {}) {
	const user = requireMfa(locals);
	await requireStaff(locals.db, user, options);
	return user;
}

export async function throttle(event: RequestEvent, scope: RateScope, key?: string) {
	const who = key ?? event.locals.user?.id ?? event.locals.meta.ipAddress ?? 'unknown';
	await hit(event.locals.db, scope, who);
	if (scope !== 'user' && scope !== 'anon') {
		await hit(event.locals.db, event.locals.user ? 'user' : 'anon', event.locals.user?.id ?? who);
	}
}

/** Parses `body` with a Zod schema; failures become a 400 with field details. */
export function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
	const result = schema.safeParse(body);
	if (!result.success) {
		const details: Record<string, string> = {};
		for (const issue of result.error.issues) {
			details[issue.path.join('.') || '_'] = issue.message;
		}
		throw new ValidationError('Invalid input.', details);
	}
	return result.data;
}

export async function readJson(request: Request): Promise<unknown> {
	if (!request.headers.get('content-type')?.includes('application/json')) {
		throw new ValidationError('Send a JSON body (Content-Type: application/json).');
	}
	try {
		return await request.json();
	} catch {
		throw new ValidationError('Malformed JSON body.');
	}
}

/** Converts a thrown error into a JSON response (unexpected errors become a generic 500). */
export function errorResponse(error: unknown, requestId?: string | null): Response {
	if (!(error instanceof DomainError)) console.error(`[${requestId ?? '-'}]`, error);
	const { status, body } = toErrorResponse(error);
	const headers: Record<string, string> = {};
	if (error instanceof TooManyRequests) headers['Retry-After'] = String(error.retryAfterSeconds);
	return json(body, { status, headers });
}

/** Wraps a JSON API handler: maps domain errors and serialises the result. */
export function api(
	handler: (event: RequestEvent) => Promise<unknown>,
	options: { status?: number } = {}
) {
	return async (event: RequestEvent): Promise<Response> => {
		try {
			const result = await handler(event);
			if (result instanceof Response) return result;
			return json(serialize(result), { status: options.status ?? 200 });
		} catch (error) {
			return errorResponse(error, event.locals.meta?.requestId);
		}
	};
}

/** Dates as ISO strings, decimals as strings, recursively. */
export function serialize(value: unknown): unknown {
	if (value === null || value === undefined) return value ?? null;
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) return value.map(serialize);
	if (typeof value === 'object') {
		const withJson = value as { toJSON?: () => unknown };
		if (typeof withJson.toJSON === 'function' && !(value.constructor === Object)) {
			return withJson.toJSON();
		}
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, serialize(item)])
		);
	}
	return value;
}

/**
 * Runs a form action: domain errors become `fail(status, { message, details })`
 * so the page can show them next to the form.
 */
export async function action<T>(
	work: () => Promise<T>
): Promise<
	T | ReturnType<typeof fail<{ message: string; code: string; details?: Record<string, unknown> }>>
> {
	try {
		return await work();
	} catch (error) {
		if (error instanceof DomainError) {
			return fail(error.status, {
				message: error.message,
				code: error.code,
				details: error.details
			});
		}
		throw error;
	}
}

/** Form values as a plain object (multi-value keys become arrays). */
export function formObject(data: FormData): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of data.entries()) {
		if (key in out) {
			const current = out[key];
			out[key] = Array.isArray(current) ? [...current, value] : [current, value];
		} else {
			out[key] = value;
		}
	}
	return out;
}

/** Reads an uploaded file from a form (null when absent or empty). */
export async function formFile(
	data: FormData,
	name: string
): Promise<{ bytes: Uint8Array; filename: string; contentType: string } | null> {
	const file = data.get(name);
	if (!(file instanceof File) || file.size === 0) return null;
	return {
		bytes: new Uint8Array(await file.arrayBuffer()),
		filename: file.name,
		contentType: file.type || 'application/octet-stream'
	};
}
