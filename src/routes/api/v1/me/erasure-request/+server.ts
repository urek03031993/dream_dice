/** POST: closes the account at once and bans the auth user; PII is purged after retention. */
import { api, requireUser } from '$lib/server/http/api';
import { requestErasure } from '$lib/server/domain/accounts/service';
import { banUser } from '$lib/server/domain/accounts/auth';
import { isStaff } from '$lib/server/domain/access';

export const POST = api(
	async ({ locals }) => {
		const user = requireUser(locals);
		const profile = await requestErasure(locals.db, {
			user,
			isStaff: !!(await isStaff(locals.db, user))
		});
		await banUser(user.id);
		await locals.supabase?.auth.signOut();
		return { detail: 'Account closed.', erasure_requested_at: profile.erasureRequestedAt };
	},
	{ status: 202 }
);
