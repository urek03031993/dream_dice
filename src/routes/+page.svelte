<script lang="ts">
	import ClosingCta from '$lib/components/ClosingCta.svelte';
	import Faq from '$lib/components/Faq.svelte';
	import Hero from '$lib/components/Hero.svelte';
	import HowItWorks from '$lib/components/HowItWorks.svelte';
	import NumberPicker from '$lib/components/NumberPicker.svelte';
	import Prizes from '$lib/components/Prizes.svelte';
	import RaffleFacts from '$lib/components/RaffleFacts.svelte';
	import SiteFooter from '$lib/components/SiteFooter.svelte';
	import SiteHeader from '$lib/components/SiteHeader.svelte';
	import { displayRaffle, setRaffle } from '$lib/content/live';

	let { data } = $props();
	const raffle = $derived(displayRaffle(data.live));
	setRaffle(() => raffle);

	const title = $derived(
		`${raffle.brand} · ${raffle.name}: ${raffle.prizes
			.map((p) => p.title)
			.slice(0, 3)
			.join(', ')}`
	);
	const description = $derived(
		`Comprá tu número por ${raffle.ticketPrice} y participá por ${raffle.prizes.length} premios. Sorteo con la Lotería Nacional el ${raffle.drawDateShort}.`
	);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<meta property="og:type" content="website" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:locale" content="es_UY" />
</svelte:head>

<SiteHeader />

<main id="contenido" tabindex="-1" class="outline-none">
	<Hero />
	<Prizes />
	<HowItWorks />
	{#if raffle.winners.length}
		<section aria-labelledby="ganadores-title" class="border-t border-line py-16">
			<div class="shell">
				<p class="eyebrow">Resultado oficial</p>
				<h2 id="ganadores-title" class="mt-5 text-4xl">
					Números <span class="gold-italic">ganadores</span>
				</h2>
				<ul class="mt-8 grid gap-4 sm:grid-cols-3">
					{#each raffle.winners as winner (winner.number + winner.prize)}
						<li class="rounded-sm border border-line bg-surface p-6">
							<p class="gold-foil font-display text-5xl tabular-nums">{winner.number}</p>
							<p class="mt-2 text-fg-muted">{winner.prize}</p>
						</li>
					{/each}
				</ul>
			</div>
		</section>
	{/if}
	<NumberPicker />
	<RaffleFacts />
	<Faq />
	<ClosingCta />
</main>

<SiteFooter />
