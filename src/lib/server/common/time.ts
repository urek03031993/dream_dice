/** Date helpers. The business calendar is Montevideo's (UTC-3, no DST). */

export const BUSINESS_TIMEZONE = 'America/Montevideo';

/** `YYYY-MM-DD` for `at` in the given timezone. */
export function localDate(at: Date = new Date(), timeZone = BUSINESS_TIMEZONE): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(at);
	const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
	return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Whole years between a `YYYY-MM-DD` birth date and a `YYYY-MM-DD` day. */
export function ageOn(dateOfBirth: string | null | undefined, day: string): number | null {
	if (!dateOfBirth) return null;
	const [by, bm, bd] = dateOfBirth.split('-').map(Number);
	const [y, m, d] = day.split('-').map(Number);
	return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export const addMinutes = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000);
export const addHours = (at: Date, hours: number) => addMinutes(at, hours * 60);
export const addDays = (at: Date, days: number) => addHours(at, days * 24);

/** Earliest of the given dates (ignores null/undefined). */
export function earliest(...dates: (Date | null | undefined)[]): Date {
	const present = dates.filter((date): date is Date => date instanceof Date);
	return new Date(Math.min(...present.map((date) => date.getTime())));
}
