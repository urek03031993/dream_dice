/**
 * MODEL REGISTRY: the only place to swap placeholders for real GLB models.
 *
 * To use a real model:
 *   1. Put the file in `static/models/` (e.g. `static/models/watch.glb`).
 *      Keep it light: < 1 MB for decor, < 50 KB for coin/bill (they are instanced).
 *   2. Change its entry in MODEL_SOURCES:
 *        watch: { type: 'glb', url: '/models/watch.glb' }
 *      Optional `rotation` fixes a model exported with another "front".
 *   3. Done. The loader centres the model and scales its longest side to
 *      TARGET_SIZE, so it lands where the placeholder was.
 *
 * Coins and bills are drawn with InstancedMesh, so only the FIRST mesh of
 * their GLB is used (one geometry + its material). Cars and watches keep the
 * whole hierarchy.
 *
 * GLTFLoader is imported lazily, so it is not in the bundle while every
 * source is a placeholder. Draco/Meshopt-compressed files need the matching
 * decoder set on the loader in `loadGltf`.
 */
import {
	Box3,
	Group,
	Mesh,
	Texture,
	Vector3,
	type BufferGeometry,
	type Material,
	type Object3D
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildBill, buildCar, buildCoin, buildWatch } from './placeholders';

export type InstancedModelKey = 'coin' | 'bill';
export type DecorModelKey = 'car' | 'watch';
export type ModelKey = InstancedModelKey | DecorModelKey;

export type ModelSource =
	| { type: 'placeholder' }
	| { type: 'glb'; url: string; rotation?: [x: number, y: number, z: number] };

export const MODEL_SOURCES: Record<ModelKey, ModelSource> = {
	coin: { type: 'placeholder' },
	bill: { type: 'placeholder' },
	car: { type: 'placeholder' },
	watch: { type: 'placeholder' }
};

/** Longest side in world units at scale 1. Matches the placeholders. */
const TARGET_SIZE: Record<ModelKey, number> = {
	coin: 1,
	bill: 1.56,
	car: 4.4,
	watch: 2.6
};

export interface InstancedAsset {
	geometry: BufferGeometry;
	material: Material | Material[];
	dispose(): void;
}

export interface DecorAsset {
	object: Object3D;
	dispose(): void;
}

const gltfCache = new Map<string, Promise<GLTF>>();

async function loadGltf(url: string): Promise<GLTF> {
	let pending = gltfCache.get(url);
	if (!pending) {
		pending = import('three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) =>
			new GLTFLoader().loadAsync(url)
		);
		gltfCache.set(url, pending);
	}
	return pending;
}

/** Centre on the origin and scale so the longest side equals `size`. */
function normalize(object: Object3D, size: number, rotation?: [number, number, number]) {
	if (rotation) object.rotation.set(...rotation);
	object.updateMatrixWorld(true);
	const box = new Box3().setFromObject(object);
	const extent = box.getSize(new Vector3());
	const center = box.getCenter(new Vector3());
	const factor = size / Math.max(extent.x, extent.y, extent.z, 1e-6);
	const wrapper = new Group();
	object.position.sub(center);
	wrapper.add(object);
	wrapper.scale.setScalar(factor);
	return wrapper;
}

function disposeObject(object: Object3D) {
	object.traverse((o) => {
		if (!(o instanceof Mesh)) return;
		o.geometry.dispose();
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
			for (const value of Object.values(m)) {
				if (value instanceof Texture) value.dispose();
			}
			m.dispose();
		}
	});
}

export async function loadInstancedAsset(
	key: InstancedModelKey,
	options: { coinSegments: number }
): Promise<InstancedAsset> {
	const source = MODEL_SOURCES[key];
	if (source.type === 'placeholder') {
		return key === 'coin' ? buildCoin(options.coinSegments) : buildBill();
	}

	const gltf = await loadGltf(source.url);
	let mesh: Mesh | undefined;
	gltf.scene.traverse((o) => {
		if (!mesh && o instanceof Mesh) mesh = o;
	});
	if (!mesh) throw new Error(`${source.url} has no mesh to instance`);

	// Bake transform, rotation fix and normalisation into a standalone geometry.
	gltf.scene.updateMatrixWorld(true);
	const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
	if (source.rotation) {
		const [x, y, z] = source.rotation;
		geometry.rotateX(x).rotateY(y).rotateZ(z);
	}
	geometry.computeBoundingBox();
	const box = geometry.boundingBox!;
	const extent = box.getSize(new Vector3());
	const center = box.getCenter(new Vector3());
	const factor = TARGET_SIZE[key] / Math.max(extent.x, extent.y, extent.z, 1e-6);
	geometry.translate(-center.x, -center.y, -center.z).scale(factor, factor, factor);

	const material = mesh.material;
	return {
		geometry,
		material,
		dispose() {
			geometry.dispose();
			for (const m of Array.isArray(material) ? material : [material]) m.dispose();
		}
	};
}

export async function loadDecorAsset(key: DecorModelKey, variant: number): Promise<DecorAsset> {
	const source = MODEL_SOURCES[key];
	if (source.type === 'placeholder') {
		return key === 'car' ? buildCar(variant) : buildWatch(variant);
	}

	const gltf = await loadGltf(source.url);
	const object = normalize(gltf.scene.clone(true), TARGET_SIZE[key], source.rotation);
	return {
		object,
		// Clones share geometry/materials with the cached GLTF; dispose them only when the
		// cache entry is dropped, otherwise the second variant would lose its buffers.
		dispose() {
			object.removeFromParent();
		}
	};
}

/** Frees every GLB kept in memory. Called when the hero scene is destroyed. */
export async function clearModelCache() {
	const entries = [...gltfCache.values()];
	gltfCache.clear();
	for (const pending of entries) {
		try {
			disposeObject((await pending).scene);
		} catch {
			// A failed load has nothing to free.
		}
	}
}
