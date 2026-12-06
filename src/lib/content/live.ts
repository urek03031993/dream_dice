/**
 * The raffle the landing shows: the marketing copy from `raffle.ts`, with the
 * live fields (price, numbers, draw date, prizes, availability) replaced by the
 * published raffle when there is one. Shared with components through context.
 */
import { getContext, setContext } from 'svelte';
import { raffle as sample, type Prize, type PrizeIcon } from './raffle';
import { formatDrawDate, formatDrawTime, formatMoney, formatShortDate } from '$lib/utils/format';

/** Serializable data loaded by `+page.server.ts`. */
export interface LiveRaffle {
	id: string;
	slug: string;
	name: string;
	status: string;
	currency: string;
	ticketPrice: string;
	ticketDigits: number;
	capacity: number;
	drawAt: string;
	salesCloseAt: string | null;
	salesOpen: boolean;
	takenNumbers: string[];
	drawSource: string | null;
	prizes: { position: number; title: string; description: string; imageUrl: string }[];
	winners: { number: string; prize: string }[];
}

export interface Purchase {
	slug: string;
	digits: number;
	capacity: number;
	taken: Set<string>;
	open: boolean;
}

const RANKS = [
	'Primer premio',
	'Segundo premio',
	'Tercer premio',
	'Cuarto premio',
	'Quinto premio'
];
const ICONS: PrizeIcon[] = ['car', 'watch', 'cash'];

export function displayRaffle(live: LiveRaffle | null) {
	if (!live)
		return { ...sample, purchase: null as Purchase | null, winners: [] as LiveRaffle['winners'] };
	const max = (live.capacity - 1).toString().padStart(live.ticketDigits, '0');
	const prizes: Prize[] = live.prizes.length
		? live.prizes.map((prize, index) => ({
				rank: RANKS[prize.position - 1] ?? `Premio ${prize.position}`,
				title: prize.title,
				description: prize.description,
				icon: ICONS[index % ICONS.length],
				image: prize.imageUrl
					? { src: prize.imageUrl, width: 1200, height: 900, alt: prize.title }
					: undefined
			}))
		: [...sample.prizes];
	while (prizes.length < 3) prizes.push(sample.prizes[prizes.length]);
	return {
		...sample,
		name: live.name,
		ticketPrice: formatMoney(live.ticketPrice, live.currency),
		totalTickets: live.capacity.toLocaleString('es-UY'),
		ticketRange: `${'0'.repeat(live.ticketDigits)} a ${max}`,
		drawAt: live.drawAt,
		drawDateLabel: formatDrawDate(live.drawAt),
		drawDateShort: formatShortDate(live.drawAt),
		drawTimeLabel: formatDrawTime(live.drawAt),
		drawMethod: live.drawSource
			? `Últimas ${live.ticketDigits} cifras del primer premio de ${live.drawSource} de esa noche.`
			: sample.drawMethod,
		prizes,
		purchase: {
			slug: live.slug,
			digits: live.ticketDigits,
			capacity: live.capacity,
			taken: new Set(live.takenNumbers),
			open: live.salesOpen
		} as Purchase | null,
		winners: live.winners
	};
}

export type DisplayRaffle = ReturnType<typeof displayRaffle>;

const KEY = Symbol('raffle');

export function setRaffle(value: () => DisplayRaffle) {
	setContext(KEY, value);
}

/** The landing's raffle; falls back to the sample content outside the landing. */
export function useRaffle(): DisplayRaffle {
	const get = getContext<(() => DisplayRaffle) | undefined>(KEY);
	return get ? get() : displayRaffle(null);
}
