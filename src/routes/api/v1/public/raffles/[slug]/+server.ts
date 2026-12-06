import { api, throttle } from '$lib/server/http/api';
import { getPublicRaffle, takenNumbers } from '$lib/server/domain/raffles/service';

export const GET = api(async (event) => {
	await throttle(event, 'public_raffles');
	const { raffle, prizes, rule, beneficiary } = await getPublicRaffle(
		event.locals.db,
		event.params.slug!
	);
	return {
		id: raffle.id,
		slug: raffle.publicSlug,
		name: raffle.publicName,
		description: raffle.publicDescription,
		status: raffle.status,
		currency: raffle.currency,
		ticket_price: raffle.ticketPrice,
		ticket_digits: raffle.ticketDigits,
		total_ticket_capacity: raffle.totalTicketCapacity,
		sales_open_at: raffle.salesOpenAt,
		sales_close_at: raffle.salesCloseAt,
		official_draw_at: raffle.officialDrawAt,
		immutable_config_hash: raffle.immutableConfigHash,
		legal_terms_sha256: raffle.legalTermsSha256,
		beneficiary: beneficiary?.tradeName || beneficiary?.legalName,
		draw_rule: rule && {
			source: rule.officialSourceName,
			url: rule.officialSourceUrl,
			draw_identifier: rule.drawIdentifier,
			matching_method: rule.matchingMethod,
			unsold_winning_number_policy: rule.unsoldWinningNumberPolicy,
			rule_sha256: rule.ruleSha256
		},
		prizes: prizes.map((p) => ({
			position: p.position,
			title: p.title,
			description: p.description,
			market_value_amount: p.marketValueAmount,
			market_value_currency: p.marketValueCurrency,
			image_url: p.imageUrl
		})),
		taken_numbers:
			raffle.status === 'sales_open' ? await takenNumbers(event.locals.db, raffle.id) : []
	};
});
