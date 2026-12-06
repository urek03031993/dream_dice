/**
 * Art direction for the hero scene in one place: camera, rain behaviour,
 * colours and where the decorative cars and watches sit.
 */
import type { RainKindConfig } from './rain';
import type { DecorModelKey } from './models';

export const CAMERA = { z: 10, fov: 40, near: 0.1, far: 60 } as const;

/**
 * Canvas-only colours (docs/brand-guidelines.md, "Canvas-only colors").
 * Gold coins are the subject; bills are USD 100 notes in their real palette.
 */
export const SCENE_COLORS = {
	gold: '#f0b94a',
	goldLight: '#fff1c1',
	goldDeep: '#9a6b17',
	/** Edge of the coin; also the gold watch in the decor. */
	goldRim: '#e8b444',
	billPaper: '#dce0cf',
	billInk: '#2f4a3a',
	billRibbon: '#3c6fb0',
	billCopper: '#b5652f',
	keyLight: '#fff0d8'
} as const;

// Motion intensity 3/10: coins drift down in ~5 s per screen, bills float slower.
export const COIN_RAIN: RainKindConfig = {
	speed: [1.05, 1.85],
	spin: [1.1, 2.6],
	scale: [0.3, 0.5],
	depth: [-3, 2.5],
	sway: [0, 0.12],
	swayFrequency: [0.3, 0.7],
	flutter: 0
};

export const BILL_RAIN: RainKindConfig = {
	speed: [0.5, 0.9],
	spin: [0.25, 0.7],
	scale: [0.5, 0.78],
	depth: [-3.5, 1.5],
	sway: [0.25, 0.6],
	swayFrequency: [0.5, 1.05],
	flutter: 0.75
};

export interface DecorPlacement {
	model: DecorModelKey;
	/** Paint / metal variant passed to the placeholder builder. */
	variant: number;
	/** Position normalised to the frustum at depth `z` (-1..1). */
	nx: number;
	ny: number;
	z: number;
	scale: number;
	rotation: [number, number, number];
}

/** Two cars and two watches, far behind the rain, kept out of the copy column (left). */
export const DECOR_LAYOUT: DecorPlacement[] = [
	{ model: 'car', variant: 0, nx: 0.5, ny: -0.5, z: -8, scale: 1.9, rotation: [0.12, -0.55, 0] },
	{ model: 'car', variant: 1, nx: 0.12, ny: 0.66, z: -14, scale: 1.8, rotation: [0.18, 2.5, 0] },
	{
		model: 'watch',
		variant: 0,
		nx: 0.74,
		ny: 0.48,
		z: -6.5,
		scale: 1.25,
		rotation: [0.35, -0.45, 0.2]
	},
	{
		model: 'watch',
		variant: 1,
		nx: 0.1,
		ny: -0.74,
		z: -10,
		scale: 1.3,
		rotation: [-0.25, 0.5, -0.3]
	}
];

export const DECOR = {
	/** Final opacity of the composited layer. */
	opacity: 0.3,
	/** Render target size as a fraction of the drawing buffer. Lower = softer + cheaper. */
	resolution: 0.3,
	/** Blur radius in render-target texels. */
	blurRadius: 2.2,
	/** Seconds per full drift cycle. Slow on purpose. */
	driftPeriod: 38
} as const;
