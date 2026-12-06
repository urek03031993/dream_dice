<!--
  Threlte canvas for the hero. Loaded with a dynamic import by
  LuxuryHeroBackground, so three.js never runs during SSR and stays out of the
  initial bundle.
-->
<script lang="ts">
	import { Canvas } from '@threlte/core';
	import { NeutralToneMapping, WebGLRenderer } from 'three';
	import type { QualityProfile } from '$lib/three/quality';
	import SceneRoot from './scene/SceneRoot.svelte';

	interface Props {
		profile: QualityProfile;
		animate: boolean;
		active: boolean;
		onready?: () => void;
		onfailure?: (error: unknown) => void;
		ondegrade?: () => void;
	}

	let { profile, ...sceneProps }: Props = $props();

	// The renderer is created once, so the initial antialias choice is final.
	// svelte-ignore state_referenced_locally
	const antialias = profile.antialias;

	const createRenderer = (canvas: HTMLCanvasElement) =>
		new WebGLRenderer({
			canvas,
			alpha: true,
			antialias,
			powerPreference: 'high-performance',
			stencil: false
		});
</script>

<Canvas
	{createRenderer}
	dpr={profile.dpr}
	toneMapping={NeutralToneMapping}
	shadows={false}
	autoRender={false}
	renderMode="on-demand"
>
	<SceneRoot {profile} {...sceneProps} />
</Canvas>
