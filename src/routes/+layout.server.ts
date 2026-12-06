/** Data every page can use: who is signed in, and which raffle is on sale (for "Comprar número"). */
import { and, eq, sql } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';
import { raffles } from '$lib/server/db/schema';

export const load: LayoutServerLoad = async ({ locals }) => {
	let openRaffleSlug: string | null = null;
	try {
		const [open] = await locals.db
			.select({ slug: raffles.publicSlug })
			.from(raffles)
			.where(and(eq(raffles.status, 'sales_open'), sql`${raffles.salesCloseAt} > now()`))
			.limit(1);
		openRaffleSlug = open?.slug ?? null;
	} catch {
		// No database: the site still works with the sample content.
	}
	return {
		user: locals.user ? { email: locals.user.email } : null,
		openRaffleSlug
	};
};
