<!--
  Asymmetric bento with exactly three cells: the car leads (tall), the watch and
  the cash share the right column. The cash cell is typographic on purpose:
  the amount itself is the image, set in gold like the coins in the hero.
-->
<script lang="ts">
	import CarProfileIcon from 'phosphor-svelte/lib/CarProfileIcon';
	import WatchIcon from 'phosphor-svelte/lib/WatchIcon';
	import { type Prize } from '$lib/content/raffle';
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();

	const [first, second, third] = raffle.prizes as readonly Prize[];
</script>

{#snippet numeral(value: string)}
	<span
		class="font-display text-2xl leading-none font-medium text-accent-text italic"
		aria-hidden="true">{value}</span
	>
{/snippet}

{#snippet media(prize: Prize, ratio: string, mark: string)}
	<figure
		class="relative overflow-hidden rounded-sm border border-line bg-surface"
		style:aspect-ratio={ratio}
	>
		{#if prize.image}
			<img
				src={prize.image.src}
				width={prize.image.width}
				height={prize.image.height}
				alt={prize.image.alt}
				loading="lazy"
				decoding="async"
				class="absolute inset-0 h-full w-full object-cover"
			/>
		{:else}
			<!-- TODO: product photo. Add `image` to this prize in src/lib/content/raffle.ts. -->
			<div class="marble absolute inset-0 grid place-items-center" aria-hidden="true">
				<div class="spotlight absolute inset-0"></div>
				<span class="relative text-gold-deep">
					{#if prize.icon === 'car'}
						<CarProfileIcon size={112} weight="thin" />
					{:else}
						<WatchIcon size={88} weight="thin" />
					{/if}
				</span>
			</div>
		{/if}
		<span
			class="absolute top-4 left-4 border border-line bg-ink/75 px-3 py-1.5 font-display text-xl leading-none text-accent-text italic"
			aria-hidden="true">{mark}</span
		>
	</figure>
{/snippet}

<section id="premios" aria-labelledby="premios-title" class="py-24 lg:py-32">
	<div class="shell">
		<div class="flex flex-wrap items-end justify-between gap-6">
			<div>
				<p class="eyebrow">Los premios</p>
				<h2 id="premios-title" class="mt-5 text-[2.5rem] leading-[1.05] sm:text-6xl">
					Tres premios, <span class="gold-italic">un solo número</span>.
				</h2>
			</div>
			<p class="max-w-[34ch] text-fg-muted">
				Tu número participa por los tres. Los ganadores salen de la lotería oficial de esa noche.
			</p>
		</div>

		<ul class="mt-14 grid gap-12 lg:grid-cols-12 lg:grid-rows-[auto_auto] lg:gap-x-10 lg:gap-y-12">
			<li class="lg:col-span-7 lg:row-span-2">
				{@render media(first, '4 / 3', 'I')}
				<p class="mt-6 text-sm tracking-[0.18em] text-accent-text uppercase">{first.rank}</p>
				<h3 class="mt-2 text-3xl sm:text-4xl">{first.title}</h3>
				<p class="mt-3 max-w-[52ch] text-fg-muted">{first.description}</p>
			</li>

			<li class="grid gap-6 sm:grid-cols-2 sm:items-end lg:col-span-5 lg:grid-cols-1">
				{@render media(second, '16 / 10', 'II')}
				<div>
					<p class="text-sm tracking-[0.18em] text-accent-text uppercase">{second.rank}</p>
					<h3 class="mt-2 text-3xl">{second.title}</h3>
					<p class="mt-3 text-fg-muted">{second.description}</p>
				</div>
			</li>

			<li class="rounded-sm border border-line bg-surface p-8 lg:col-span-5">
				<div class="flex items-center justify-between">
					<p class="text-sm tracking-[0.18em] text-accent-text uppercase">{third.rank}</p>
					{@render numeral('III')}
				</div>
				<h3
					class="gold-foil mt-6 font-display text-6xl leading-none font-semibold lining-nums tabular-nums sm:text-7xl"
				>
					{third.title}
				</h3>
				{#if third.caption}<p class="mt-2 text-lg">{third.caption}</p>{/if}
				<p class="mt-3 text-fg-muted">{third.description}</p>
			</li>
		</ul>
	</div>
</section>

<style>
	/* Warm pool of light behind the placeholder icon, as if the prize sat on a plinth. */
	.spotlight {
		background: radial-gradient(
			ellipse 55% 50% at 50% 55%,
			rgb(214 176 100 / 0.14),
			transparent 70%
		);
	}
</style>
