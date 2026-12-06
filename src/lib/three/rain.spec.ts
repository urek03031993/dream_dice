import { describe, expect, it } from 'vitest';
import {
	createRainField,
	halfHeightAt,
	stepRainField,
	type RainKindConfig,
	type RainView
} from './rain';

const view: RainView = { cameraZ: 10, tanHalfFov: Math.tan((40 * Math.PI) / 360), aspect: 16 / 9 };

const config: RainKindConfig = {
	speed: [1, 2],
	spin: [0.5, 1],
	scale: [0.4, 0.6],
	depth: [-3, 2],
	sway: [0, 0],
	swayFrequency: [0.2, 0.4],
	flutter: 0
};

/** Deterministic PRNG so the tests do not depend on Math.random. */
function seeded(seed = 7) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return (s - 1) / 2147483646;
	};
}

describe('createRainField', () => {
	it('allocates typed arrays sized to the instance count', () => {
		const field = createRainField(24, config, view, seeded());
		expect(field.count).toBe(24);
		expect(field.py).toBeInstanceOf(Float32Array);
		expect(field.py.length).toBe(24);
	});

	it('spawns everything above the viewport by default', () => {
		const field = createRainField(40, config, view, seeded());
		for (let i = 0; i < field.count; i++) {
			expect(field.py[i]).toBeGreaterThan(halfHeightAt(view, field.pz[i]));
		}
	});

	it('scatters particles across the viewport for static frames', () => {
		const field = createRainField(40, config, view, seeded(), { scatter: true });
		const visible = Array.from(field.py).filter(
			(y, i) => Math.abs(y) < halfHeightAt(view, field.pz[i])
		);
		expect(visible.length).toBeGreaterThan(30);
	});

	it('keeps depth, scale and speed inside the configured ranges', () => {
		const field = createRainField(50, config, view, seeded());
		for (let i = 0; i < field.count; i++) {
			expect(field.pz[i]).toBeGreaterThanOrEqual(config.depth[0]);
			expect(field.pz[i]).toBeLessThanOrEqual(config.depth[1]);
			expect(field.scale[i]).toBeGreaterThanOrEqual(config.scale[0]);
			expect(field.scale[i]).toBeLessThanOrEqual(config.scale[1]);
			expect(field.speed[i]).toBeGreaterThanOrEqual(config.speed[0]);
			expect(field.speed[i]).toBeLessThanOrEqual(config.speed[1]);
		}
	});
});

describe('stepRainField', () => {
	it('moves particles down at their own speed', () => {
		const field = createRainField(10, config, view, seeded(), { scatter: true });
		field.py.fill(0);
		stepRainField(field, 0.05, 0.05, view, seeded());
		for (let i = 0; i < field.count; i++) {
			expect(-field.py[i]).toBeCloseTo(field.speed[i] * 0.05, 4);
		}
	});

	it('recycles particles that leave through the bottom back to the top', () => {
		const field = createRainField(1, config, view, seeded());
		const floor = halfHeightAt(view, field.pz[0]);
		field.py[0] = -floor - 5;
		stepRainField(field, 0.016, 1, view, seeded(3));
		expect(field.py[0]).toBeGreaterThan(halfHeightAt(view, field.pz[0]));
	});

	it('never lets the field drain: the count stays constant over a long run', () => {
		const field = createRainField(30, config, view, seeded());
		const random = seeded(11);
		for (let t = 0; t < 2000; t++) stepRainField(field, 1 / 30, t / 30, view, random);
		expect(field.count).toBe(30);
		for (let i = 0; i < field.count; i++) {
			const h = halfHeightAt(view, field.pz[i]);
			expect(field.py[i]).toBeGreaterThan(-h - 2);
			expect(Number.isFinite(field.rx[i])).toBe(true);
		}
	});

	it('clamps huge deltas (tab resumed after a pause) so nothing teleports', () => {
		const field = createRainField(5, config, view, seeded(), { scatter: true });
		const before = Float32Array.from(field.py);
		stepRainField(field, 30, 30, view, seeded());
		for (let i = 0; i < field.count; i++) {
			expect(before[i] - field.py[i]).toBeLessThanOrEqual(field.speed[i] * 0.1 + 1e-6);
		}
	});
});
