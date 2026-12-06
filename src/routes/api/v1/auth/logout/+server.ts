/** POST: revokes the session (cookie or bearer). */
import { api, requireUser } from '$lib/server/http/api';

export const POST = api(async ({ locals }) => {
	requireUser(locals);
	await locals.supabase?.auth.signOut();
	return { detail: 'Signed out.' };
});
