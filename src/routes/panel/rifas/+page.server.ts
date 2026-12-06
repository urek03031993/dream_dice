import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { action, formObject, parse, requireMfa } from '$lib/server/http/api';
import { raffleDraftSchema } from '$lib/server/http/schemas';
import { createRaffleDraft, rafflesForActor } from '$lib/server/domain/raffles/service';
import { listOrganizations } from '$lib/server/domain/organizations/service';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = requireMfa(locals);
	const [rows, orgs] = await Promise.all([
		rafflesForActor(locals.db, actor),
		listOrganizations(locals.db)
	]);
	return {
		raffles: rows.map((r) => ({
			id: r.id,
			name: r.publicName,
			slug: r.publicSlug,
			status: r.status,
			drawAt: r.officialDrawAt.toISOString(),
			price: r.ticketPrice,
			currency: r.currency
		})),
		operators: orgs
			.filter((o) => o.organizationType === 'operator')
			.map((o) => ({ id: o.id, name: o.legalName })),
		beneficiaries: orgs
			.filter((o) => o.organizationType === 'beneficiary')
			.map((o) => ({ id: o.id, name: o.legalName }))
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const actor = requireMfa(locals);
		const raw = formObject(await request.formData());
		let id: string | null = null;
		const result = await action(async () => {
			const b = parse(raffleDraftSchema, raw);
			const raffle = await createRaffleDraft(locals.db, {
				actor,
				operatorId: b.operator_id,
				beneficiaryId: b.beneficiary_id,
				publicSlug: b.public_slug,
				publicName: b.public_name,
				publicDescription: b.public_description,
				currency: b.currency,
				ticketPrice: b.ticket_price,
				totalTicketCapacity: b.total_ticket_capacity,
				ticketDigits: b.ticket_digits,
				salesOpenAt: b.sales_open_at ?? null,
				salesCloseAt: b.sales_close_at,
				officialDrawAt: b.official_draw_at,
				allowedDeliveryCountries: b.allowed_delivery_countries,
				regulatoryReference: b.regulatory_reference
			});
			id = raffle.id;
			return null;
		});
		if (id) redirect(303, `/panel/rifas/${id}`);
		return result;
	}
};
