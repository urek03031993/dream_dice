import { api, parse, readJson, requireMfa } from '$lib/server/http/api';
import { prizeSchema } from '$lib/server/http/schemas';
import { addPrize } from '$lib/server/domain/raffles/service';

export const POST = api(
	async (event) => {
		const actor = requireMfa(event.locals);
		const b = parse(prizeSchema, await readJson(event.request));
		return addPrize(event.locals.db, {
			actor,
			raffleId: event.params.id!,
			position: b.position,
			title: b.title,
			description: b.description,
			brand: b.brand,
			model: b.model,
			serialNumber: b.serial_number,
			marketValueAmount: b.market_value_amount,
			marketValueCurrency: b.market_value_currency,
			valuationDate: b.valuation_date,
			ownerOrganizationId: b.owner_organization_id,
			deliveryResponsibleId: b.delivery_responsible_id,
			deliveryCountries: b.delivery_countries,
			deliveryLocationDescription: b.delivery_location_description,
			deliveryDeadlineDays: b.delivery_deadline_days,
			imageUrl: b.image_url
		});
	},
	{ status: 201 }
);
