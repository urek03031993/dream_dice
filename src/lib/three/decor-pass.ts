/**
 * Cars and watches behind the rain, out of focus.
 *
 * Real depth-of-field is too expensive for a background. Instead:
 *   1. render the decor into a small target (DECOR.resolution of the screen),
 *   2. blur it with a 17-tap kernel at that small size,
 *   3. composite behind the rain with a single bilinear tap per screen pixel.
 * All the expensive sampling happens on ~9% of the pixels; upsampling the
 * blurred image adds even more softness for free. The decor moves slowly, so
 * steps 1-2 run every other frame.
 */
import {
	AmbientLight,
	CustomBlending,
	DirectionalLight,
	Euler,
	Group,
	Mesh,
	OneFactor,
	OneMinusSrcAlphaFactor,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector2,
	WebGLRenderTarget,
	type Camera,
	type Texture,
	type WebGLRenderer
} from 'three';
import { loadDecorAsset, type DecorAsset } from './models';
import { halfHeightAt, type RainView } from './rain';
import { DECOR, SCENE_COLORS, type DecorPlacement } from './scene-config';

const vertexShader = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;

const blurShader = /* glsl */ `
	uniform sampler2D tInput;
	uniform vec2 texel;
	uniform float radius;
	varying vec2 vUv;

	void main() {
		vec4 sum = texture2D(tInput, vUv) * 0.16;
		for (int i = 0; i < 8; i++) {
			float a = float(i) * 0.785398;
			vec2 dir = vec2(cos(a), sin(a)) * texel * radius;
			sum += texture2D(tInput, vUv + dir) * 0.065;
			sum += texture2D(tInput, vUv + dir * 2.2 + vec2(dir.y, -dir.x) * 0.6) * 0.04;
		}
		gl_FragColor = sum;
	}
`;

const compositeShader = /* glsl */ `
	uniform sampler2D tInput;
	uniform float opacity;
	varying vec2 vUv;

	void main() {
		gl_FragColor = texture2D(tInput, vUv);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
		gl_FragColor *= opacity;
	}
`;

/**
 * Plain 8-bit linear targets. sRGB targets would band less, but some drivers
 * (SwiftShader, parts of ANGLE on mobile) emulate them and drop to ~1 fps.
 * The blur and the low opacity hide the banding anyway.
 */
const createTarget = (depthBuffer: boolean) => new WebGLRenderTarget(1, 1, { depthBuffer });

const fullscreenQuad = (material: ShaderMaterial) => {
	const mesh = new Mesh(new PlaneGeometry(2, 2), material);
	mesh.frustumCulled = false;
	return mesh;
};

interface Item {
	asset: DecorAsset;
	placement: DecorPlacement;
	base: Euler;
	phase: number;
}

export class DecorPass {
	readonly scene = new Scene();
	readonly quad: Mesh<PlaneGeometry, ShaderMaterial>;
	private readonly target = createTarget(true);
	private readonly blurTarget = createTarget(false);
	private readonly blurScene = new Scene();
	private readonly blurQuad: Mesh<PlaneGeometry, ShaderMaterial>;
	private items: Item[] = [];
	private frame = 0;

	constructor(environment: Texture | null) {
		this.scene.environment = environment;
		this.scene.environmentIntensity = 0.9;
		const key = new DirectionalLight(SCENE_COLORS.keyLight, 2.2);
		key.position.set(-4, 6, 8);
		this.scene.add(key, new AmbientLight('#ffffff', 0.25));

		this.blurQuad = fullscreenQuad(
			new ShaderMaterial({
				vertexShader,
				fragmentShader: blurShader,
				uniforms: {
					tInput: { value: this.target.texture },
					texel: { value: new Vector2(1, 1) },
					radius: { value: DECOR.blurRadius }
				},
				depthTest: false,
				depthWrite: false,
				toneMapped: false
			})
		);
		this.blurScene.add(this.blurQuad);

		this.quad = fullscreenQuad(
			new ShaderMaterial({
				vertexShader,
				fragmentShader: compositeShader,
				uniforms: {
					tInput: { value: this.blurTarget.texture },
					opacity: { value: DECOR.opacity }
				},
				// Kept in the OPAQUE list on purpose: with renderOrder -1 it is drawn first,
				// so the rain always lands on top. Blending is set by hand (premultiplied).
				transparent: false,
				blending: CustomBlending,
				blendSrc: OneFactor,
				blendDst: OneMinusSrcAlphaFactor,
				blendSrcAlpha: OneFactor,
				blendDstAlpha: OneMinusSrcAlphaFactor,
				depthTest: false,
				depthWrite: false
			})
		);
		this.quad.name = 'decor-composite';
		this.quad.renderOrder = -1;
	}

	async load(layout: DecorPlacement[]) {
		const assets = await Promise.all(layout.map((p) => loadDecorAsset(p.model, p.variant)));
		this.items = assets.map((asset, i) => {
			const placement = layout[i];
			const holder = new Group();
			holder.add(asset.object);
			this.scene.add(holder);
			return {
				asset,
				placement,
				base: new Euler(...placement.rotation),
				phase: i * 1.7
			};
		});
	}

	/** Places the decor in normalised frustum coordinates so it follows the viewport shape. */
	layout(view: RainView) {
		// Portrait screens show a narrow slice of the scene: shrink so the objects stay recognisable.
		const fit = Math.min(1, Math.max(0.55, view.aspect / 1.6));
		for (const { asset, placement } of this.items) {
			const holder = asset.object.parent!;
			const h = halfHeightAt(view, placement.z);
			holder.position.set(placement.nx * h * view.aspect, placement.ny * h, placement.z);
			holder.scale.setScalar(placement.scale * fit);
		}
	}

	setSize(width: number, height: number) {
		const w = Math.max(1, Math.round(width * DECOR.resolution));
		const h = Math.max(1, Math.round(height * DECOR.resolution));
		this.target.setSize(w, h);
		this.blurTarget.setSize(w, h);
		this.blurQuad.material.uniforms.texel.value.set(1 / w, 1 / h);
	}

	/** Very slow drift: a few degrees of yaw and a small bob over ~40 s. */
	update(time: number) {
		const w = (time / DECOR.driftPeriod) * Math.PI * 2;
		for (const { asset, base, phase } of this.items) {
			const holder = asset.object.parent!;
			holder.rotation.set(
				base.x + Math.sin(w + phase) * 0.04,
				base.y + Math.sin(w * 0.8 + phase) * 0.18,
				base.z
			);
			asset.object.position.y = Math.sin(w * 1.3 + phase) * 0.12;
		}
	}

	render(renderer: WebGLRenderer, camera: Camera, force = false) {
		if (!force && this.frame++ % 2 === 1) return;
		const previous = renderer.getRenderTarget();
		renderer.setRenderTarget(this.target);
		renderer.setClearColor(0x000000, 0);
		renderer.clear();
		renderer.render(this.scene, camera);
		renderer.setRenderTarget(this.blurTarget);
		renderer.clear();
		renderer.render(this.blurScene, camera);
		renderer.setRenderTarget(previous);
	}

	set visible(value: boolean) {
		this.quad.visible = value;
	}

	get visible() {
		return this.quad.visible;
	}

	dispose() {
		for (const { asset } of this.items) asset.dispose();
		this.items = [];
		this.scene.clear();
		this.target.dispose();
		this.blurTarget.dispose();
		this.blurQuad.geometry.dispose();
		this.blurQuad.material.dispose();
		this.quad.removeFromParent();
		this.quad.geometry.dispose();
		this.quad.material.dispose();
	}
}
