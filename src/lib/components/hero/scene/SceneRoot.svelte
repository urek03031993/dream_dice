<!--
  Everything that lives inside the Threlte <Canvas>: camera, lighting, the money
  rain and the blurred decor layer, plus the frame loop.

  Rendering is manual (autoRender off) because the decor is drawn into its own
  render target before the main scene. The update task only runs while the
  hero is on screen, the tab is visible and motion is allowed; when it stops,
  on-demand rendering means no more frames are drawn.
-->
<script lang="ts">
	import { T, useScheduler, useTask, useThrelte } from '@threlte/core';
	import { onDestroy, onMount } from 'svelte';
	import {
		DirectionalLight,
		PMREMGenerator,
		Vector2,
		type PerspectiveCamera,
		type WebGLRenderTarget
	} from 'three';
	import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
	import { DecorPass } from '$lib/three/decor-pass';
	import { MoneyRain } from '$lib/three/money-rain';
	import { clearModelCache, loadInstancedAsset, type InstancedAsset } from '$lib/three/models';
	import type { QualityProfile } from '$lib/three/quality';
	import type { RainView } from '$lib/three/rain';
	import {
		BILL_RAIN,
		CAMERA,
		COIN_RAIN,
		DECOR_LAYOUT,
		SCENE_COLORS
	} from '$lib/three/scene-config';

	interface Props {
		profile: QualityProfile;
		/** false under prefers-reduced-motion: render one static frame. */
		animate: boolean;
		/** false when the tab is hidden or the hero is scrolled away. */
		active: boolean;
		onready?: () => void;
		onfailure?: (error: unknown) => void;
		/** Called once if the first seconds run below ~40 fps. */
		ondegrade?: () => void;
	}

	let { profile, animate, active, onready, onfailure, ondegrade }: Props = $props();

	const { renderer, scene, invalidate, renderStage } = useThrelte();
	const schedulerContext = useScheduler();

	let camera = $state.raw<PerspectiveCamera>();
	let rain = $state.raw<MoneyRain>();
	let decor = $state.raw<DecorPass>();
	let ready = $state(false);

	const view: RainView = {
		cameraZ: CAMERA.z,
		tanHalfFov: Math.tan((CAMERA.fov * Math.PI) / 360),
		aspect: 1
	};

	// Image-based lighting generated from three's built-in RoomEnvironment: no HDR download.
	const pmrem = new PMREMGenerator(renderer);
	const room = new RoomEnvironment();
	const environment: WebGLRenderTarget = pmrem.fromScene(room, 0.04);
	room.dispose();
	pmrem.dispose();
	scene.environment = environment.texture;
	scene.environmentIntensity = 0.85;

	const keyLight = new DirectionalLight(SCENE_COLORS.keyLight, 2.4);
	keyLight.position.set(-5, 7, 9);

	const assets: InstancedAsset[] = [];
	let destroyed = false;

	onMount(() => {
		const canvas = renderer.domElement;
		const lost = (event: Event) => {
			event.preventDefault();
			onfailure?.(new Error('WebGL context lost'));
		};
		canvas.addEventListener('webglcontextlost', lost);
		load();
		return () => canvas.removeEventListener('webglcontextlost', lost);
	});

	async function load() {
		try {
			const [coin, bill] = await Promise.all([
				loadInstancedAsset('coin', { coinSegments: profile.coinSegments }),
				loadInstancedAsset('bill', { coinSegments: profile.coinSegments })
			]);
			assets.push(coin, bill);

			let pass: DecorPass | undefined;
			if (profile.decor) {
				pass = new DecorPass(environment.texture);
				await pass.load(DECOR_LAYOUT);
			}
			if (destroyed) {
				pass?.dispose();
				return;
			}

			syncView();
			rain = new MoneyRain(
				{ asset: coin, count: profile.coins, config: COIN_RAIN },
				{ asset: bill, count: profile.bills, config: BILL_RAIN },
				view,
				// The rain is endless, so the first frame should already show it falling:
				// particles start spread over the hero (this is also the reduced-motion still).
				{ scatter: true }
			);
			decor = pass;
			decor?.layout(view);
			ready = true;
			invalidate();
			onready?.();
		} catch (error) {
			onfailure?.(error);
		}
	}

	function syncView() {
		if (camera) view.aspect = camera.aspect;
	}

	let time = 0;
	// FPS monitor state, in real (unclamped) seconds.
	let elapsed = 0;
	let sampled = 0;
	let sampleTime = 0;
	let monitored = false;
	let skipSample = true;

	// Pause = stop the browser animation loop entirely, not just skip frames.
	// The callback mirrors Threlte's own loop (scheduler.run + reset invalidation).
	const loop = (time: number) => {
		schedulerContext.scheduler.run(time);
		schedulerContext.frameInvalidated.current = false;
	};
	$effect(() => {
		renderer.setAnimationLoop(active ? loop : null);
		if (active) {
			// The first delta after a pause spans the whole pause: keep it out of the FPS sample.
			skipSample = true;
			invalidate();
		}
	});

	// Runtime downgrade (fewer particles, no decor) without rebuilding the scene.
	$effect(() => {
		rain?.setCounts(profile.coins, profile.bills);
		if (decor) decor.visible = profile.decor;
		invalidate();
	});

	// Reduced motion toggled at runtime: one fresh still frame.
	$effect(() => {
		if (!animate) invalidate();
	});

	useTask(
		'dd-update',
		(delta) => {
			if (!rain) return;
			const dt = Math.min(delta, 0.1);
			time += dt;
			syncView();
			rain.update(dt, time, view);
			if (decor?.visible) {
				decor.layout(view);
				decor.update(time);
			}

			// FPS monitor: skip the first second (shader compile), then average ~3 s.
			if (skipSample) {
				skipSample = false;
			} else if (!monitored) {
				elapsed += delta;
				if (elapsed > 1) {
					sampled++;
					sampleTime += delta;
				}
				if (sampleTime > 3) {
					monitored = true;
					if (sampled / sampleTime < 40) ondegrade?.();
				}
			}
		},
		{ running: () => ready && animate && active }
	);

	const bufferSize = new Vector2();
	const decorSize = new Vector2(-1, -1);

	useTask(
		'dd-render',
		() => {
			if (!rain || !camera) return;
			syncView();
			if (decor?.visible) {
				renderer.getDrawingBufferSize(bufferSize);
				const resized = !bufferSize.equals(decorSize);
				if (resized) {
					decorSize.copy(bufferSize);
					decor.setSize(bufferSize.x, bufferSize.y);
					decor.layout(view);
				}
				decor.render(renderer, camera, resized || !animate);
			}
			renderer.setRenderTarget(null);
			renderer.render(scene, camera);
		},
		{ stage: renderStage, autoInvalidate: false }
	);

	onDestroy(() => {
		destroyed = true;
		rain?.dispose();
		decor?.dispose();
		for (const asset of assets) asset.dispose();
		environment.dispose();
		scene.environment = null;
		void clearModelCache();
	});
</script>

<T.PerspectiveCamera
	makeDefault
	bind:ref={camera}
	position={[0, 0, CAMERA.z]}
	fov={CAMERA.fov}
	near={CAMERA.near}
	far={CAMERA.far}
/>

<T is={keyLight} />
<T.AmbientLight intensity={0.2} />

{#if decor}
	<T is={decor.quad} />
{/if}

{#if rain}
	<T is={rain.group} />
{/if}
