/**
 * Money rain simulation. No physics: every particle falls at a constant speed,
 * spins at constant angular velocity and sways on a sine. When it leaves the
 * bottom of the view frustum it is recycled above the top edge, so the field
 * never empties and never allocates after creation.
 *
 * State lives in flat typed arrays (struct-of-arrays) so a step touches no
 * objects and creates no garbage. Rendering code reads these arrays to write
 * InstancedMesh matrices.
 */

export type Range = readonly [min: number, max: number];

export interface RainKindConfig {
	/** World units per second. */
	speed: Range;
	/** Radians per second on the main axis. */
	spin: Range;
	scale: Range;
	/** World-space z band. The camera looks down -z from `cameraZ`. */
	depth: Range;
	/** Horizontal sway amplitude, world units. */
	sway: Range;
	/** Sway angular frequency, radians per second. */
	swayFrequency: Range;
	/**
	 * Paper flutter amplitude in radians. 0 = rigid tumbling (coins);
	 * > 0 = rocking and tilting with the sway (bills).
	 */
	flutter: number;
}

export interface RainView {
	cameraZ: number;
	/** tan(verticalFov / 2) */
	tanHalfFov: number;
	aspect: number;
}

export interface RainField {
	readonly count: number;
	readonly flutter: number;
	/** Horizontal position normalised to the frustum width at the particle depth (-1..1). */
	nx: Float32Array;
	px: Float32Array;
	py: Float32Array;
	pz: Float32Array;
	rx: Float32Array;
	ry: Float32Array;
	rz: Float32Array;
	spinX: Float32Array;
	spinY: Float32Array;
	spinZ: Float32Array;
	speed: Float32Array;
	scale: Float32Array;
	phase: Float32Array;
	sway: Float32Array;
	swayFrequency: Float32Array;
}

/** Longest step we simulate. Prevents teleporting after a tab was hidden. */
export const MAX_STEP = 0.1;
/** Extra room above/below the frustum so objects never pop in or out. */
const EDGE_MARGIN = 1;
const TAU = Math.PI * 2;

export function halfHeightAt(view: RainView, z: number): number {
	return view.tanHalfFov * (view.cameraZ - z);
}

const between = (random: () => number, [min, max]: Range) => min + random() * (max - min);
const sign = (random: () => number) => (random() < 0.5 ? -1 : 1);

function spawnAbove(
	field: RainField,
	i: number,
	view: RainView,
	random: () => number,
	spread: number
) {
	const h = halfHeightAt(view, field.pz[i]);
	field.py[i] = h + EDGE_MARGIN + random() * h * spread;
	// Slightly wider than the frustum so the edges are never empty.
	field.nx[i] = (random() * 2 - 1) * 1.08;
}

export function createRainField(
	count: number,
	config: RainKindConfig,
	view: RainView,
	random: () => number = Math.random,
	options: { scatter?: boolean } = {}
): RainField {
	const arr = () => new Float32Array(count);
	const field: RainField = {
		count,
		flutter: config.flutter,
		nx: arr(),
		px: arr(),
		py: arr(),
		pz: arr(),
		rx: arr(),
		ry: arr(),
		rz: arr(),
		spinX: arr(),
		spinY: arr(),
		spinZ: arr(),
		speed: arr(),
		scale: arr(),
		phase: arr(),
		sway: arr(),
		swayFrequency: arr()
	};

	for (let i = 0; i < count; i++) {
		field.pz[i] = between(random, config.depth);
		field.speed[i] = between(random, config.speed);
		field.scale[i] = between(random, config.scale);
		field.sway[i] = between(random, config.sway);
		field.swayFrequency[i] = between(random, config.swayFrequency);
		field.phase[i] = random() * TAU;

		const spin = between(random, config.spin);
		field.spinX[i] = spin * sign(random);
		field.spinY[i] = spin * 0.6 * sign(random);
		field.spinZ[i] = spin * 0.3 * sign(random);

		field.rx[i] = random() * TAU;
		field.ry[i] = random() * TAU;
		field.rz[i] = random() * TAU;

		if (options.scatter) {
			const h = halfHeightAt(view, field.pz[i]);
			field.py[i] = (random() * 2 - 1) * h;
			field.nx[i] = (random() * 2 - 1) * 1.08;
		} else {
			// Staggered over two screen heights so the first frames are a drizzle, not a wall.
			spawnAbove(field, i, view, random, 2);
		}
	}

	updateHorizontal(field, view, 0);
	return field;
}

function updateHorizontal(field: RainField, view: RainView, time: number) {
	for (let i = 0; i < field.count; i++) {
		const halfWidth = halfHeightAt(view, field.pz[i]) * view.aspect;
		field.px[i] =
			field.nx[i] * halfWidth +
			field.sway[i] * Math.sin(time * field.swayFrequency[i] + field.phase[i]);
	}
}

const wrapAngle = (a: number) => (a > TAU || a < -TAU ? a % TAU : a);

export function stepRainField(
	field: RainField,
	delta: number,
	time: number,
	view: RainView,
	random: () => number = Math.random
): void {
	const dt = Math.min(Math.max(delta, 0), MAX_STEP);

	for (let i = 0; i < field.count; i++) {
		field.py[i] -= field.speed[i] * dt;

		if (field.py[i] < -halfHeightAt(view, field.pz[i]) - EDGE_MARGIN) {
			spawnAbove(field, i, view, random, 0.5);
		}

		if (field.flutter > 0) {
			// Paper: rock around x and tilt with the sway instead of tumbling.
			const w = time * field.swayFrequency[i] + field.phase[i];
			field.rx[i] = field.flutter * Math.sin(w * 1.7);
			field.rz[i] = field.flutter * 0.6 * Math.cos(w);
			field.ry[i] = wrapAngle(field.ry[i] + field.spinY[i] * dt);
		} else {
			field.rx[i] = wrapAngle(field.rx[i] + field.spinX[i] * dt);
			field.ry[i] = wrapAngle(field.ry[i] + field.spinY[i] * dt);
			field.rz[i] = wrapAngle(field.rz[i] + field.spinZ[i] * dt);
		}
	}

	updateHorizontal(field, view, time);
}
