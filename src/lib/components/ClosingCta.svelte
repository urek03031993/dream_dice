<!-- Final call. The page's only glow: one soft gold pool behind the headline. -->
<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
	import BuyButton from './BuyButton.svelte';
</script>

<section
	aria-labelledby="cierre-title"
	class="marble relative isolate overflow-hidden border-t border-line py-28 lg:py-40"
>
	<div class="glow pointer-events-none absolute inset-0 -z-1" aria-hidden="true"></div>
	<div class="shell flex flex-col items-center text-center">
		<p class="eyebrow">Últimos números</p>
		<h2 id="cierre-title" class="mt-6 max-w-[18ch] text-[2.75rem] leading-[1.02] sm:text-7xl">
			Elige tu número antes del <span class="gold-italic whitespace-nowrap"
				>{raffle.drawDateShort}</span
			>.
		</h2>
		<p class="mt-6 max-w-[44ch] text-lg text-fg-muted">
			{raffle.ticketPrice} por número. Elegí, pagá online o en efectivo y recibí tu boleta digital.
		</p>
		<BuyButton class="mt-10" />
		<p class="mt-4 text-sm text-fg-muted">{raffle.supportHours}</p>
	</div>
</section>

<style>
	.glow {
		background: radial-gradient(
			ellipse 50% 55% at 50% 55%,
			rgb(214 176 100 / 0.18),
			transparent 70%
		);
	}
</style>
