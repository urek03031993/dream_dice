import { describe, expect, it } from 'vitest';
import { PARTICLE_LIMITS, degradeProfile, resolveQuality, type DeviceSignals } from './quality';

const desktop: DeviceSignals = {
	viewportWidth: 1440,
	coarsePointer: false,
	devicePixelRatio: 2,
	hardwareConcurrency: 12,
	deviceMemory: 16,
	saveData: false
};

const phone: DeviceSignals = {
	viewportWidth: 390,
	coarsePointer: true,
	devicePixelRatio: 3,
	hardwareConcurrency: 8,
	deviceMemory: 8,
	saveData: false
};

describe('resolveQuality', () => {
	it('uses the desktop maximums and caps DPR at 1.5', () => {
		const q = resolveQuality(desktop);
		expect(q.tier).toBe('desktop');
		expect(q.coins).toBe(PARTICLE_LIMITS.desktop.coins);
		expect(q.bills).toBe(PARTICLE_LIMITS.desktop.bills);
		expect(q.coins).toBeLessThanOrEqual(80);
		expect(q.bills).toBeLessThanOrEqual(35);
		expect(q.dpr).toBe(1.5);
		expect(q.decor).toBe(true);
	});

	it('keeps native DPR when it is already below the cap', () => {
		expect(resolveQuality({ ...desktop, devicePixelRatio: 1 }).dpr).toBe(1);
	});

	it('uses the mobile maximums and DPR 1 on small touch screens', () => {
		const q = resolveQuality(phone);
		expect(q.tier).toBe('mobile');
		expect(q.coins).toBeLessThanOrEqual(25);
		expect(q.bills).toBeLessThanOrEqual(15);
		expect(q.dpr).toBe(1);
	});

	it('treats a narrow desktop window as mobile', () => {
		expect(resolveQuality({ ...desktop, viewportWidth: 600 }).tier).toBe('mobile');
	});

	it('drops decor and reduces particles on weak hardware', () => {
		const q = resolveQuality({ ...desktop, hardwareConcurrency: 2, deviceMemory: 2 });
		expect(q.tier).toBe('low');
		expect(q.decor).toBe(false);
		expect(q.coins).toBeLessThan(PARTICLE_LIMITS.desktop.coins);
		expect(q.bills).toBeLessThan(PARTICLE_LIMITS.desktop.bills);
	});

	it('treats Save-Data as a weak device', () => {
		expect(resolveQuality({ ...phone, saveData: true }).decor).toBe(false);
	});

	it('does not penalise browsers that hide hardware hints', () => {
		const q = resolveQuality({
			...desktop,
			hardwareConcurrency: undefined,
			deviceMemory: undefined
		});
		expect(q.tier).toBe('desktop');
	});
});

describe('degradeProfile', () => {
	it('hides decor and cuts particle counts', () => {
		const q = degradeProfile(resolveQuality(desktop));
		expect(q.decor).toBe(false);
		expect(q.coins).toBe(Math.round(PARTICLE_LIMITS.desktop.coins * 0.5));
		expect(q.bills).toBe(Math.round(PARTICLE_LIMITS.desktop.bills * 0.5));
		expect(q.tier).toBe('low');
	});
});
