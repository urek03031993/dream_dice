/** POST: creates a raffle draft (operator owner or campaign operator, aal2). */
import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { raffleDraftSchema } from '$lib/server/http/schemas';
import { createRaffleDraft, rafflesForActor } from '$lib/server/domain/raffles/service';

export const GET = api(async ({ locals }) => rafflesForActor(locals.db, requireMfa(locals)));

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const b = parse(raffleDraftSchema, await readJson(event.request));
		return createRaffleDraft(event.locals.db, {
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
	},
	{ status: 201 }
);
