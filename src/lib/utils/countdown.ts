export interface Remaining {
	days: number;
	hours: number;
	minutes: number;
	seconds: number;
	totalMs: number;
	ended: boolean;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function getRemaining(target: Date | number, now: number): Remaining {
	const targetMs = typeof target === 'number' ? target : target.getTime();
	const totalMs = Math.max(0, targetMs - now);

	return {
		days: Math.floor(totalMs / DAY),
		hours: Math.floor((totalMs % DAY) / HOUR),
		minutes: Math.floor((totalMs % HOUR) / MINUTE),
		seconds: Math.floor((totalMs % MINUTE) / SECOND),
		totalMs,
		ended: totalMs === 0
	};
}

export function pad2(value: number): string {
	return String(value).padStart(2, '0');
}
