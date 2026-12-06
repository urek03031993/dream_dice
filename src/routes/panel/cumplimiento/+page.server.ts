import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, requireMfa } from '$lib/server/http/api';
import { resolveAlertSchema } from '$lib/server/http/schemas';
import { listAlerts, resolveAlert } from '$lib/server/domain/compliance/service';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireMfa(locals);
	const status = (url.searchParams.get('estado') ?? 'open') as 'open' | 'dismissed' | 'reported';
	return {
		status,
		alerts: (await listAlerts(locals.db, { status })).map((a) => ({
			id: a.id,
			kind: a.kind,
			status: a.status,
			amount: a.amount,
			currency: a.currency,
			details: a.details,
			createdAt: a.createdAt.toISOString(),
			note: a.resolutionNote
		}))
	};
};

export const actions: Actions = {
	resolve: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		return action(async () => {
			const b = parse(resolveAlertSchema, raw);
			await resolveAlert(locals.db, {
				alertId: String(raw.alert_id),
				reviewer: actor,
				status: b.status,
				note: b.note
			});
			return { success: 'Alerta resuelta.' };
		});
	}
};
