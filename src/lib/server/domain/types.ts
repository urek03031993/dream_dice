/** Types shared by every domain service. */

/** The authenticated user acting, as resolved by hooks.server.ts. Null for system actions. */
export interface Actor {
	id: string;
	email?: string;
}

/** Request metadata recorded on audit events (never part of the hash). */
export interface RequestMeta {
	ipAddress?: string | null;
	userAgent?: string | null;
	requestId?: string | null;
}
