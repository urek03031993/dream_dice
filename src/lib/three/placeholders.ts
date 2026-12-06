/**
 * Primitive-geometry stand-ins for the real models. Each builder returns
 * objects at the same scale and orientation the GLB replacements are
 * normalised to in `models.ts`, so swapping them does not move anything.
 *
 * Orientation convention: +Y up, +X is the "front"/right, faces look at +Z.
 */
import {
	BoxGeometry,
	CircleGeometry,
	CylinderGeometry,
	ExtrudeGeometry,
	Group,
	Mesh,
	MeshPhysicalMaterial,
	MeshStandardMaterial,
	PlaneGeometry,
	Shape,
	TorusGeometry,
	type BufferGeometry,
	type Material
} from 'three';
import { SCENE_COLORS } from './scene-config';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBillTextures, createCoinFaceTextures, createReededEdgeBump } from './textures';

export const COIN_RADIUS = 0.5;
export const BILL_SIZE = { width: 1.56, height: 0.66 } as const;

/**
 * Gold coin: cylinder with the faces pointing at the camera. Material groups: [rim, top, bottom].
 * Relief (rim, beads, legend, die) comes from a bump map; the edge is reeded.
 */
export function buildCoin(segments: number) {
	const geometry = new CylinderGeometry(COIN_RADIUS, COIN_RADIUS, 0.075, segments, 1);
	geometry.rotateX(Math.PI / 2);

	const face = createCoinFaceTextures();
	const reeds = createReededEdgeBump();
	const rim = new MeshStandardMaterial({
		color: SCENE_COLORS.goldRim,
		metalness: 1,
		roughness: 0.3,
		bumpMap: reeds,
		bumpScale: 1.5
	});
	const faces = new MeshStandardMaterial({
		color: '#ffffff',
		map: face.map,
		bumpMap: face.bump,
		bumpScale: 3,
		metalness: 1,
		roughness: 0.26
	});

	return {
		geometry: geometry as BufferGeometry,
		material: [rim, faces, faces] as Material[],
		dispose() {
			geometry.dispose();
			rim.dispose();
			faces.dispose();
			face.map.dispose();
			face.bump.dispose();
			reeds.dispose();
		}
	};
}

/** Same surface seen from behind: reversed winding, flipped normals, mirrored U. */
function backFace(front: BufferGeometry): BufferGeometry {
	const back = front.clone();
	const index = back.index!;
	for (let i = 0; i < index.count; i += 3) {
		const b = index.getX(i + 1);
		index.setX(i + 1, index.getX(i + 2));
		index.setX(i + 2, b);
	}
	const normal = back.attributes.normal;
	for (let i = 0; i < normal.count; i++) {
		normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
	}
	// Mirroring U makes the back print read left-to-right when the note flips over.
	const uv = back.attributes.uv;
	for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
	return back;
}

/**
 * USD 100 note: a slightly curved plane so it catches light like paper.
 * Front and back are separate single-sided faces (material groups [front, back]),
 * so each side shows its own print and no lettering appears mirrored.
 */
export function buildBill() {
	const front = new PlaneGeometry(BILL_SIZE.width, BILL_SIZE.height, 12, 1);
	const pos = front.attributes.position;
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i) / (BILL_SIZE.width / 2);
		pos.setZ(i, x * x * 0.09);
	}
	front.computeVertexNormals();
	const back = backFace(front);
	const geometry = mergeGeometries([front, back], true)!;
	front.dispose();
	back.dispose();

	const maps = createBillTextures();
	const paper = { roughness: 0.85, metalness: 0 };
	const frontMaterial = new MeshStandardMaterial({ map: maps.front, ...paper });
	const backMaterial = new MeshStandardMaterial({ map: maps.back, ...paper });

	return {
		geometry: geometry as BufferGeometry,
		material: [frontMaterial, backMaterial] as Material[],
		dispose() {
			geometry.dispose();
			frontMaterial.dispose();
			backMaterial.dispose();
			maps.front.dispose();
			maps.back.dispose();
		}
	};
}

const CAR_PAINT = ['#8b8f91', '#7a3d27'];
const WATCH_METAL = ['#b9bcbe', SCENE_COLORS.goldRim];
const WATCH_DIAL = ['#1c1f22', '#e9e2d4'];

/** Disposes every geometry and material reachable from the group, once each. */
function disposeGroup(group: Group) {
	const seen = new Set<{ dispose(): void }>();
	group.traverse((o) => {
		if (!(o instanceof Mesh)) return;
		seen.add(o.geometry);
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) seen.add(m);
	});
	seen.forEach((d) => d.dispose());
}

function extrude(shape: Shape, depth: number) {
	const geometry = new ExtrudeGeometry(shape, {
		depth,
		bevelEnabled: true,
		bevelThickness: 0.06,
		bevelSize: 0.05,
		bevelSegments: 3,
		curveSegments: 16
	});
	geometry.translate(0, 0, -depth / 2);
	return geometry;
}

/** Sports coupe silhouette: extruded side profile + narrower glasshouse + four wheels. 4.4 units long. */
export function buildCar(variant = 0) {
	const group = new Group();

	const body = new Shape();
	body.moveTo(-2.15, 0.22);
	body.lineTo(2.05, 0.22);
	body.quadraticCurveTo(2.3, 0.26, 2.27, 0.46);
	body.quadraticCurveTo(1.6, 0.66, 0.75, 0.78);
	body.lineTo(-1.6, 0.84);
	body.quadraticCurveTo(-2.12, 0.82, -2.22, 0.6);
	body.lineTo(-2.2, 0.34);
	body.quadraticCurveTo(-2.19, 0.23, -2.15, 0.22);

	const cabin = new Shape();
	cabin.moveTo(0.78, 0.76);
	cabin.quadraticCurveTo(0.25, 1.1, -0.3, 1.15);
	cabin.lineTo(-0.85, 1.12);
	cabin.quadraticCurveTo(-1.45, 1.02, -1.78, 0.8);
	cabin.lineTo(0.78, 0.76);

	const paint = new MeshPhysicalMaterial({
		color: CAR_PAINT[variant % CAR_PAINT.length],
		metalness: 0.55,
		roughness: 0.32,
		clearcoat: 1,
		clearcoatRoughness: 0.15
	});
	const glass = new MeshStandardMaterial({ color: '#0e1011', metalness: 0.9, roughness: 0.08 });
	const tyre = new MeshStandardMaterial({ color: '#141515', roughness: 0.9 });
	const rim = new MeshStandardMaterial({ color: '#c8c9c6', metalness: 1, roughness: 0.25 });

	group.add(new Mesh(extrude(body, 1.75), paint));
	group.add(new Mesh(extrude(cabin, 1.3), glass));

	const tyreGeometry = new CylinderGeometry(0.37, 0.37, 0.28, 28);
	tyreGeometry.rotateX(Math.PI / 2);
	const rimGeometry = new CircleGeometry(0.24, 24);

	for (const x of [-1.38, 1.4]) {
		for (const z of [-0.86, 0.86]) {
			const wheel = new Mesh(tyreGeometry, tyre);
			wheel.position.set(x, 0.37, z);
			const face = new Mesh(rimGeometry, rim);
			face.position.set(x, 0.37, z + Math.sign(z) * 0.145);
			if (z < 0) face.rotation.y = Math.PI;
			group.add(wheel, face);
		}
	}

	// Centre on the origin like the normalised GLB would be.
	group.position.y = -0.6;
	const root = new Group().add(group);
	return { object: root, dispose: () => disposeGroup(group) };
}

/** Wristwatch facing +Z: case, bezel, dial, indices, hands, crown and strap. ~2.6 units tall with strap. */
export function buildWatch(variant = 0) {
	const group = new Group();
	const metal = new MeshStandardMaterial({
		color: WATCH_METAL[variant % WATCH_METAL.length],
		metalness: 1,
		roughness: 0.22
	});
	const dial = new MeshStandardMaterial({
		color: WATCH_DIAL[variant % WATCH_DIAL.length],
		roughness: 0.55
	});
	const ink = new MeshStandardMaterial({
		color: variant % 2 === 0 ? '#e9e2d4' : '#2a2622',
		metalness: 0.4,
		roughness: 0.4
	});
	const strap = new MeshStandardMaterial({
		color: variant % 2 === 0 ? '#202224' : '#4a2a1d',
		roughness: 0.85
	});

	const caseGeometry = new CylinderGeometry(1, 1, 0.3, 48);
	caseGeometry.rotateX(Math.PI / 2);
	group.add(new Mesh(caseGeometry, metal));

	const bezel = new Mesh(new TorusGeometry(0.96, 0.08, 14, 64), metal);
	bezel.position.z = 0.15;
	group.add(bezel);

	const face = new Mesh(new CircleGeometry(0.88, 48), dial);
	face.position.z = 0.16;
	group.add(face);

	const indexGeometry = new BoxGeometry(0.05, 0.16, 0.02);
	for (let i = 0; i < 12; i++) {
		const a = (i / 12) * Math.PI * 2;
		const index = new Mesh(indexGeometry, ink);
		index.position.set(Math.sin(a) * 0.72, Math.cos(a) * 0.72, 0.17);
		index.rotation.z = -a;
		group.add(index);
	}

	const hour = new Mesh(new BoxGeometry(0.06, 0.45, 0.02), ink);
	hour.geometry.translate(0, 0.2, 0);
	hour.position.z = 0.18;
	hour.rotation.z = -1.1;
	const minute = new Mesh(new BoxGeometry(0.04, 0.68, 0.02), ink);
	minute.geometry.translate(0, 0.32, 0);
	minute.position.z = 0.19;
	minute.rotation.z = 0.9;
	group.add(hour, minute);

	const crown = new Mesh(new CylinderGeometry(0.11, 0.11, 0.2, 18), metal);
	crown.rotation.z = Math.PI / 2;
	crown.position.x = 1.08;
	group.add(crown);

	const strapGeometry = new BoxGeometry(1.05, 0.95, 0.14);
	for (const dir of [1, -1]) {
		const piece = new Mesh(strapGeometry, strap);
		piece.position.set(0, dir * 1.38, -0.04);
		piece.rotation.x = dir * -0.28;
		group.add(piece);
	}

	return { object: group, dispose: () => disposeGroup(group) };
}
