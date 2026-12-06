import { api, throttle } from '$lib/server/http/api';
import { listPublicRaffles } from '$lib/server/domain/raffles/service';

export const GET = api(async (event) => {
	await throttle(event, 'public_raffles');
	return (await listPublicRaffles(event.locals.db)).map(({ raffle, prizes }) => ({
		slug: raffle.publicSlug,
		name: raffle.publicName,
		status: raffle.status,
		currency: raffle.currency,
		ticket_price: raffle.ticketPrice,
		total_ticket_capacity: raffle.totalTicketCapacity,
		sales_open_at: raffle.salesOpenAt,
		sales_close_at: raffle.salesCloseAt,
		official_draw_at: raffle.officialDrawAt,
		prizes: prizes.map((p) => ({
			position: p.position,
			title: p.title,
			market_value_amount: p.marketValueAmount,
			market_value_currency: p.marketValueCurrency
		}))
	}));
});
