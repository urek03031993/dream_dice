<!--
  Layers 1-3 of the hero: marble base, the static composition and the 3D scene.

  - SSR renders the marble and the static composition only.
  - On mount: WebGL check -> quality profile -> dynamic import of the scene.
  - The scene is paused when the tab is hidden or the hero leaves the viewport.
  - prefers-reduced-motion renders a single still 3D frame.
  - Any failure (no WebGL, import error, context lost) keeps the static fallback.
  - Decorative only: aria-hidden and pointer-events: none.
-->
<script lang="ts">
	import { onMount, type Component } from 'svelte';
	import { dev } from '$app/environment';
	import {
		degradeProfile,
		readDeviceSignals,
		resolveQuality,
		type QualityProfile
	} from '$lib/three/quality';
	import { isWebGLAvailable } from '$lib/three/webgl';
	import StaticFallback from './StaticFallback.svelte';

	type SceneProps = {
		profile: QualityProfile;
		animate: boolean;
		active: boolean;
		onready?: () => void;
		onfailure?: (error: unknown) => void;
		ondegrade?: () => void;
	};

	let mode = $state<'pending' | 'webgl' | 'fallback'>('pending');
	let Scene = $state.raw<Component<SceneProps>>();
	let profile = $state.raw<QualityProfile>();
	let reducedMotion = $state(false);
	let pageVisible = $state(true);
	let inView = $state(true);
	let sceneReady = $state(false);
	let host: HTMLDivElement;
	/** Dev-only QA switch: `?hero=full` forces the full desktop scene, `?hero=low` the degraded one. */
	let qualityLocked = false;

	onMount(() => {
		if (!isWebGLAvailable()) {
			mode = 'fallback';
			return;
		}

		const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		reducedMotion = motionQuery.matches;
		const onMotionChange = (e: MediaQueryListEvent) => (reducedMotion = e.matches);
		motionQuery.addEventListener('change', onMotionChange);

		const onVisibility = () => (pageVisible = document.visibilityState === 'visible');
		onVisibility();
		document.addEventListener('visibilitychange', onVisibility);

		const observer = new IntersectionObserver(([entry]) => (inView = entry.isIntersecting), {
			rootMargin: '80px 0px'
		});
		observer.observe(host);

		const signals = readDeviceSignals();
		const override = dev ? new URLSearchParams(location.search).get('hero') : null;
		qualityLocked = override === 'full' || override === 'low';
		profile =
			override === 'full'
				? resolveQuality({
						...signals,
						hardwareConcurrency: undefined,
						deviceMemory: undefined,
						saveData: false
					})
				: override === 'low'
					? degradeProfile(resolveQuality(signals))
					: resolveQuality(signals);

		let cancelled = false;
		import('./HeroScene.svelte')
			.then((module) => {
				if (cancelled) return;
				Scene = module.default;
				mode = 'webgl';
			})
			.catch(fail);

		return () => {
			cancelled = true;
			motionQuery.removeEventListener('change', onMotionChange);
			document.removeEventListener('visibilitychange', onVisibility);
			observer.disconnect();
		};
	});

	function fail(error: unknown) {
		console.warn('[hero] 3D scene unavailable, using static background.', error);
		mode = 'fallback';
		sceneReady = false;
	}

	function degrade() {
		if (profile && !qualityLocked) profile = degradeProfile(profile);
	}
</script>

<div
	bind:this={host}
	class="marble pointer-events-none absolute inset-0 overflow-hidden"
	aria-hidden="true"
>
	<div class="fallback absolute inset-0" class:hidden-layer={sceneReady}>
		<StaticFallback />
	</div>

	{#if mode === 'webgl' && Scene && profile}
		<div class="scene absolute inset-0" class:hidden-layer={!sceneReady}>
			<Scene
				{profile}
				animate={!reducedMotion}
				active={pageVisible && inView}
				onready={() => (sceneReady = true)}
				onfailure={fail}
				ondegrade={degrade}
			/>
		</div>
	{/if}
</div>

<style>
	.fallback,
	.scene {
		transition: opacity 700ms var(--ease-out-soft);
	}

	.hidden-layer {
		opacity: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.fallback,
		.scene {
			transition: none;
		}
	}
</style>
