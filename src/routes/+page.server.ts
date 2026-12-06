/**
 * Landing data: the featured raffle (open one first) with live availability.
 * Any failure (no database configured, connection error) falls back to the
 * sample content, so the landing always renders.
 */
import type { PageServerLoad } from './$types';
import type { LiveRaffle } from '$lib/content/live';
import { featuredRaffle, takenNumbers } from '$lib/server/domain/raffles/service';
import { publicWinners } from '$lib/server/domain/official-results/service';
import { mayAcceptSales } from '$lib/server/domain/raffles/service';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	let live: LiveRaffle | null = null;
	try {
		const featured = await featuredRaffle(locals.db);
		if (featured) {
			const { raffle, prizes, rule } = featured;
			const open = mayAcceptSales(raffle);
			live = {
				id: raffle.id,
				slug: raffle.publicSlug,
				name: raffle.publicName,
				status: raffle.status,
				currency: raffle.currency,
				ticketPrice: raffle.ticketPrice,
				ticketDigits: raffle.ticketDigits,
				capacity: raffle.totalTicketCapacity,
				drawAt: raffle.officialDrawAt.toISOString(),
				salesCloseAt: raffle.salesCloseAt?.toISOString() ?? null,
				salesOpen: open,
				takenNumbers: open ? await takenNumbers(locals.db, raffle.id) : [],
				drawSource: rule?.officialSourceName ?? null,
				prizes: prizes.map((prize) => ({
					position: prize.position,
					title: prize.title,
					description: prize.description,
					imageUrl: prize.imageUrl
				})),
				winners: ['awarded', 'fulfilment_in_progress', 'closed'].includes(raffle.status)
					? (await publicWinners(locals.db, raffle.id)).map((w) => ({
							number: w.number,
							prize: w.prize
						}))
					: []
			};
		}
	} catch (error) {
		console.warn('Landing falls back to sample content:', (error as Error).message);
	}
	// Availability changes with every sale: cache briefly at the edge only.
	setHeaders({ 'cache-control': 'public, max-age=0, s-maxage=30' });
	return { live };
};
