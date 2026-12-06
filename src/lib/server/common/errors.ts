/**
 * Errors thrown by domain services. Routes turn them into HTTP responses with
 * `toErrorResponse`, so services never import SvelteKit or know about HTTP.
 *
 * `code` is a stable, machine-readable identifier. The purchase gate, for
 * example, uses a distinct PermissionDenied code per failed check.
 */

export abstract class DomainError extends Error {
	abstract readonly status: 400 | 401 | 403 | 404 | 409 | 429;
	readonly code: string;
	readonly details?: Record<string, unknown>;

	constructor(message: string, code: string, details?: Record<string, unknown>) {
		super(message);
		this.name = new.target.name;
		this.code = code;
		this.details = details;
	}
}

export class ValidationError extends DomainError {
	readonly status = 400 as const;
	constructor(message: string, details?: Record<string, unknown>) {
		super(message, 'validation_error', details);
	}
}

export class PermissionDenied extends DomainError {
	readonly status = 403 as const;
	constructor(message: string, code = 'permission_denied') {
		super(message, code);
	}
}

export class NotFound extends DomainError {
	readonly status = 404 as const;
	constructor(message: string) {
		super(message, 'not_found');
	}
}

/** An operation that is invalid for the aggregate's current state. */
export class Conflict extends DomainError {
	readonly status = 409 as const;
	constructor(message: string) {
		super(message, 'conflict');
	}
}

/** Rate limit exceeded. */
export class TooManyRequests extends DomainError {
	readonly status = 429 as const;
	readonly retryAfterSeconds: number;
	constructor(retryAfterSeconds: number) {
		super('Too many requests. Try again later.', 'throttled');
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

/** No authenticated user. */
export class NotAuthenticated extends DomainError {
	readonly status = 401 as const;
	constructor(message = 'Authentication required.') {
		super(message, 'not_authenticated');
	}
}

export interface ErrorBody {
	code: string;
	message: string;
	details?: Record<string, unknown>;
}

/** Unexpected errors become a generic 500: their messages can contain SQL or internals. */
export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
	if (error instanceof DomainError) {
		const body: ErrorBody = { code: error.code, message: error.message };
		if (error.details) body.details = error.details;
		return { status: error.status, body };
	}
	return { status: 500, body: { code: 'internal_error', message: 'Internal server error.' } };
}
