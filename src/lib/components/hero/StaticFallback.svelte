<!--
  Still composition shown when WebGL is unavailable or fails, and server-rendered
  as the first paint until the canvas is ready. CSS only: no images to load.
  Depth comes from size, blur and opacity, matching the 3D scene's layers.
-->
<script lang="ts">
	interface Piece {
		kind: 'coin' | 'bill';
		x: number;
		y: number;
		size: number;
		rotate: number;
		tilt: number;
		blur: number;
		opacity: number;
	}

	// x/y in % of the hero; weighted to the right so the copy column stays calm.
	const pieces: Piece[] = [
		{ kind: 'bill', x: 70, y: 10, size: 11, rotate: -18, tilt: 0.92, blur: 0, opacity: 0.85 },
		{ kind: 'bill', x: 86, y: 52, size: 9, rotate: 24, tilt: 0.8, blur: 1.5, opacity: 0.6 },
		{ kind: 'bill', x: 56, y: 72, size: 8, rotate: -8, tilt: 0.7, blur: 3, opacity: 0.4 },
		{ kind: 'bill', x: 18, y: 86, size: 7, rotate: 14, tilt: 0.75, blur: 4, opacity: 0.25 },
		{ kind: 'coin', x: 62, y: 30, size: 3.2, rotate: 0, tilt: 0.45, blur: 0, opacity: 1 },
		{ kind: 'coin', x: 80, y: 22, size: 2.4, rotate: 0, tilt: 0.85, blur: 0, opacity: 0.95 },
		{ kind: 'coin', x: 92, y: 36, size: 2, rotate: 0, tilt: 0.3, blur: 1, opacity: 0.8 },
		{ kind: 'coin', x: 74, y: 44, size: 2.8, rotate: 0, tilt: 0.65, blur: 0, opacity: 1 },
		{ kind: 'coin', x: 68, y: 62, size: 1.8, rotate: 0, tilt: 0.55, blur: 2, opacity: 0.6 },
		{ kind: 'coin', x: 88, y: 78, size: 3, rotate: 0, tilt: 0.4, blur: 0, opacity: 0.9 },
		{ kind: 'coin', x: 52, y: 12, size: 1.6, rotate: 0, tilt: 0.9, blur: 2.5, opacity: 0.5 },
		{ kind: 'coin', x: 40, y: 58, size: 1.4, rotate: 0, tilt: 0.5, blur: 3, opacity: 0.35 },
		{ kind: 'coin', x: 30, y: 18, size: 1.5, rotate: 0, tilt: 0.7, blur: 3.5, opacity: 0.3 }
	];
</script>

<div class="absolute inset-0 overflow-hidden">
	{#each pieces as p, i (i)}
		<span
			class={p.kind}
			style:left="{p.x}%"
			style:top="{p.y}%"
			style:--size="{p.size}vw"
			style:--rotate="{p.rotate}deg"
			style:--tilt={p.tilt}
			style:filter={p.blur ? `blur(${p.blur}px)` : undefined}
			style:opacity={p.opacity}
		></span>
	{/each}
</div>

<style>
	span {
		position: absolute;
		display: block;
		transform: translate(-50%, -50%) rotate(var(--rotate)) scaleY(var(--tilt));
	}

	/* Gold coin: polished field, raised rim, beaded ring, light from the top-left. */
	.coin {
		width: max(var(--size), 18px);
		aspect-ratio: 1;
		border-radius: 50%;
		background:
			radial-gradient(circle at 34% 30%, rgb(255 246 214 / 0.85), transparent 36%),
			radial-gradient(circle, transparent 54%, rgb(255 236 170 / 0.55) 55% 57%, transparent 58%),
			radial-gradient(circle, transparent 62%, rgb(110 70 10 / 0.5) 63%, transparent 67%),
			radial-gradient(circle at 50% 50%, #ffd36e, #f0b94a 55%, #9a6b17);
		box-shadow:
			inset 0 0 0 2px rgb(255 228 150 / 0.55),
			0 0.4vw 1.2vw rgb(15 14 12 / 0.6);
	}

	/*
	 * USD 100 note: green-grey paper, dark green frame, blue security ribbon,
	 * portrait oval and the copper "100" corner.
	 */
	.bill {
		width: max(var(--size), 72px);
		aspect-ratio: 2.35;
		border-radius: 1px;
		background:
			linear-gradient(90deg, transparent 42%, #3c6fb0 42% 45%, transparent 45%),
			radial-gradient(
				ellipse 13% 33% at 60% 50%,
				rgb(47 74 58 / 0.75),
				rgb(47 74 58 / 0.75) 92%,
				transparent 96%
			),
			radial-gradient(ellipse 9% 14% at 88% 74%, rgb(181 101 47 / 0.85), transparent 80%),
			radial-gradient(
					circle at 25% 52%,
					transparent 30%,
					rgb(29 31 28 / 0.4) 32% 36%,
					transparent 38%
				)
				0 0 / 100% 100%,
			radial-gradient(ellipse 30% 50% at 70% 50%, rgb(232 196 160 / 0.4), transparent 75%),
			#dce0cf;
		box-shadow:
			inset 0 0 0 3px #dce0cf,
			inset 0 0 0 5px rgb(47 74 58 / 0.85),
			0 0.6vw 1.6vw rgb(15 14 12 / 0.55);
	}
</style>
