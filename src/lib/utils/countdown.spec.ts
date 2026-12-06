import { describe, expect, it } from 'vitest';
import { getRemaining, pad2 } from './countdown';

const target = Date.UTC(2026, 11, 20, 1, 0, 0);

describe('getRemaining', () => {
	it('splits the remaining time into days, hours, minutes and seconds', () => {
		const now = target - ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000;
		expect(getRemaining(target, now)).toEqual({
			days: 2,
			hours: 3,
			minutes: 4,
			seconds: 5,
			totalMs: ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000,
			ended: false
		});
	});

	it('floors partial seconds instead of rounding up', () => {
		expect(getRemaining(target, target - 1500).seconds).toBe(1);
	});

	it('clamps to zero and flags the draw as ended once the target passes', () => {
		expect(getRemaining(target, target + 60_000)).toEqual({
			days: 0,
			hours: 0,
			minutes: 0,
			seconds: 0,
			totalMs: 0,
			ended: true
		});
	});

	it('accepts Date instances', () => {
		expect(getRemaining(new Date(target), target - 1000).seconds).toBe(1);
	});
});

describe('pad2', () => {
	it('pads single digits and leaves larger numbers intact', () => {
		expect(pad2(7)).toBe('07');
		expect(pad2(42)).toBe('42');
		expect(pad2(120)).toBe('120');
	});
});
