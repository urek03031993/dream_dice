<!-- Six facts grouped in two clusters (the ticket, the draw) instead of one long table. -->
<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();

	const groups = [
		{
			title: 'Tu número',
			facts: [
				{ term: 'Precio', detail: raffle.ticketPrice },
				{ term: 'Números en juego', detail: `${raffle.totalTickets}, del ${raffle.ticketRange}` },
				{ term: 'Formas de pago', detail: raffle.paymentMethods }
			]
		},
		{
			title: 'El sorteo',
			facts: [
				{ term: 'Fecha', detail: `${raffle.drawDateLabel}, ${raffle.drawTimeLabel}` },
				{ term: 'Cómo se elige', detail: raffle.drawMethod },
				{ term: 'Dónde verlo', detail: raffle.broadcast }
			]
		}
	];
</script>

<section
	id="datos"
	aria-labelledby="datos-title"
	class="border-y border-line bg-surface py-24 lg:py-32"
>
	<div class="shell">
		<p class="eyebrow">Transparencia</p>
		<h2 id="datos-title" class="mt-5 text-[2.5rem] leading-[1.05] sm:text-6xl">Datos del sorteo</h2>

		<div class="mt-12 grid gap-12 md:grid-cols-2 md:gap-10">
			{#each groups as group (group.title)}
				<div>
					<h3 class="border-b border-accent/40 pb-3 text-2xl text-accent-text">{group.title}</h3>
					<dl class="mt-6 grid gap-6">
						{#each group.facts as fact (fact.term)}
							<div class="grid gap-1 sm:grid-cols-[11rem_1fr] sm:gap-6">
								<dt class="text-sm text-fg-muted">{fact.term}</dt>
								<dd class="first-letter:uppercase">{fact.detail}</dd>
							</div>
						{/each}
					</dl>
				</div>
			{/each}
		</div>
	</div>
</section>
