/**
 * Two InstancedMesh (coins, bills) driven by the typed-array simulation in rain.ts.
 * One draw call per kind no matter how many particles; zero allocations per frame.
 */
import {
	Color,
	DynamicDrawUsage,
	Euler,
	Group,
	InstancedMesh,
	Matrix4,
	Quaternion,
	Vector3
} from 'three';
import type { InstancedAsset } from './models';
import {
	createRainField,
	stepRainField,
	type RainField,
	type RainKindConfig,
	type RainView
} from './rain';

interface Layer {
	mesh: InstancedMesh;
	field: RainField;
}

const _m = new Matrix4();
const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _e = new Euler();
const _c = new Color();

export class MoneyRain {
	readonly group = new Group();
	private layers: Layer[] = [];

	constructor(
		coins: { asset: InstancedAsset; count: number; config: RainKindConfig },
		bills: { asset: InstancedAsset; count: number; config: RainKindConfig },
		view: RainView,
		options: { scatter: boolean }
	) {
		this.group.name = 'money-rain';
		// Bills first and tinted slightly down so the gold coins stay the brightest thing in the rain.
		this.layers.push(this.createLayer(bills, view, options, ['#e6e9df', '#c3c9b8']));
		// Coins vary between bright yellow gold and a warmer, rosier gold.
		this.layers.push(this.createLayer(coins, view, options, ['#ffffff', '#ffd9a0']));
		this.writeMatrices();
	}

	private createLayer(
		kind: { asset: InstancedAsset; count: number; config: RainKindConfig },
		view: RainView,
		options: { scatter: boolean },
		tint: [string, string]
	): Layer {
		const mesh = new InstancedMesh(kind.asset.geometry, kind.asset.material, kind.count);
		mesh.instanceMatrix.setUsage(DynamicDrawUsage);
		// Instances travel the whole frustum; a cached bounding sphere would cull them wrongly.
		mesh.frustumCulled = false;

		const from = new Color(tint[0]);
		const to = new Color(tint[1]);
		for (let i = 0; i < kind.count; i++) {
			mesh.setColorAt(i, _c.copy(from).lerp(to, Math.random()));
		}

		this.group.add(mesh);
		return { mesh, field: createRainField(kind.count, kind.config, view, Math.random, options) };
	}

	update(delta: number, time: number, view: RainView) {
		for (const { field } of this.layers) stepRainField(field, delta, time, view);
		this.writeMatrices();
	}

	/** Draw fewer instances without reallocating (used when the FPS monitor degrades quality). */
	setCounts(coins: number, bills: number) {
		const [billLayer, coinLayer] = this.layers;
		billLayer.mesh.count = Math.min(bills, billLayer.field.count);
		coinLayer.mesh.count = Math.min(coins, coinLayer.field.count);
	}

	private writeMatrices() {
		for (const { mesh, field } of this.layers) {
			for (let i = 0; i < mesh.count; i++) {
				_p.set(field.px[i], field.py[i], field.pz[i]);
				_q.setFromEuler(_e.set(field.rx[i], field.ry[i], field.rz[i]));
				_s.setScalar(field.scale[i]);
				mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
			}
			mesh.instanceMatrix.needsUpdate = true;
		}
	}

	dispose() {
		for (const { mesh } of this.layers) {
			mesh.removeFromParent();
			mesh.dispose();
		}
		this.layers = [];
	}
}
