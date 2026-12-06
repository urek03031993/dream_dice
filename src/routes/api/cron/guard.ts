/** Cron endpoints are called by Supabase pg_cron + pg_net with `Authorization: Bearer <CRON_SECRET>`. */
import { timingSafeEqual } from 'node:crypto';
import { NotAuthenticated } from '$lib/server/common/errors';
import { getConfig } from '$lib/server/runtime';

export function requireCron(request: Request) {
	const secret = getConfig().cronSecret;
	const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
	const ok =
		!!secret &&
		given.length === secret.length &&
		timingSafeEqual(Buffer.from(given), Buffer.from(secret));
	if (!ok) throw new NotAuthenticated('Invalid cron secret.');
}
