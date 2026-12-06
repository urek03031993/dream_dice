<!--
  Hero, five layers bottom to top:
    1. marble background      } LuxuryHeroBackground (z-scene)
    2. blurred cars/watches   }
    3. money rain             }
    5. scrim                  (z-scrim) keeps the copy legible over the rain
    4. HTML content           (z-content) title, prizes, countdown, CTA
-->
<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
	import BuyButton from './BuyButton.svelte';
	import Countdown from './Countdown.svelte';
	import LuxuryHeroBackground from './hero/LuxuryHeroBackground.svelte';

	const facts = [
		{ term: 'Valor del número', detail: raffle.ticketPrice },
		{ term: 'Números en juego', detail: raffle.totalTickets },
		{ term: 'Premios', detail: String(raffle.prizes.length) }
	];
</script>

<section
	id="inicio"
	aria-labelledby="hero-title"
	class="relative isolate flex min-h-[calc(100dvh-var(--header-h))] items-end overflow-hidden lg:items-center"
>
	<div class="absolute inset-0 z-(--z-scene)">
		<LuxuryHeroBackground />
	</div>

	<div class="scrim pointer-events-none absolute inset-0 z-(--z-scrim)" aria-hidden="true"></div>

	<div class="shell relative z-(--z-content) pt-40 pb-12 sm:pb-16 lg:py-20">
		<div class="max-w-[48rem]">
			<p class="eyebrow">{raffle.name} · Sorteo en vivo</p>
			<h1
				id="hero-title"
				class="mt-6 text-[2.875rem] leading-[1.02] sm:text-6xl lg:text-[5.5rem] lg:leading-[0.98]"
			>
				Tu número puede valer un <span class="gold-italic">coupé 0&nbsp;km</span>.
			</h1>
			<p class="mt-6 max-w-[34rem] text-lg leading-relaxed text-fg-muted sm:text-xl">
				Rifamos un coupé deportivo, un reloj automático y USD 5.000 en efectivo. Un solo número
				participa por los tres.
			</p>

			<div class="mt-9 flex flex-wrap items-center gap-3">
				<BuyButton />
				<a href="#premios" class="btn-secondary">Ver premios</a>
			</div>

			<dl class="mt-10 grid grid-cols-3 gap-x-4 border-t border-line pt-6 sm:flex sm:gap-x-10">
				{#each facts as fact (fact.term)}
					<div class="flex flex-col-reverse gap-1">
						<dt class="text-xs tracking-[0.18em] text-fg-muted uppercase">{fact.term}</dt>
						<dd
							class="font-display text-2xl leading-none font-medium lining-nums tabular-nums sm:text-3xl"
						>
							{fact.detail}
						</dd>
					</div>
				{/each}
			</dl>

			<Countdown class="mt-8 max-w-md" />
		</div>
	</div>
</section>

<style>
	/*
	 * Layer 5. Opacity is highest exactly where the copy sits, so a bill drifting
	 * behind a headline never drops its contrast; the rain stays visible elsewhere.
	 */

	/* Mobile: copy fills the lower ~65% of the hero. */
	.scrim {
		background: linear-gradient(
			0deg,
			rgb(15 14 12 / 0.96) 0%,
			rgb(15 14 12 / 0.92) 64%,
			rgb(15 14 12 / 0.55) 82%,
			rgb(15 14 12 / 0.2) 100%
		);
	}

	/* Desktop: copy is the left column (to ~48% of the width). */
	@media (width >= 64rem) {
		.scrim {
			background:
				linear-gradient(
					90deg,
					rgb(15 14 12 / 0.95) 0%,
					rgb(15 14 12 / 0.9) 42%,
					rgb(15 14 12 / 0.45) 60%,
					rgb(15 14 12 / 0) 78%
				),
				linear-gradient(0deg, rgb(15 14 12 / 0.9) 0%, rgb(15 14 12 / 0) 22%);
		}
	}
</style>
