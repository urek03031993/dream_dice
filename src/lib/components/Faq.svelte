<!--
  Native <details>: keyboard and screen-reader support for free. The icon turn
  is the only motion and it answers the user's action.
-->
<script lang="ts">
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon';
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
</script>

<section id="preguntas" aria-labelledby="faq-title" class="py-24 lg:py-32">
	<div class="shell grid gap-10 lg:grid-cols-12">
		<div class="lg:col-span-4">
			<p class="eyebrow">Dudas</p>
			<h2 id="faq-title" class="mt-5 text-[2.5rem] leading-[1.05] sm:text-6xl">
				Preguntas frecuentes
			</h2>
		</div>

		<div class="divide-y divide-line border-y border-line lg:col-span-8">
			{#each raffle.faqs as faq (faq.question)}
				<details class="group">
					<summary
						class="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-lg font-medium transition-colors group-open:text-accent-text hover:text-accent-text [&::-webkit-details-marker]:hidden"
					>
						{faq.question}
						<PlusIcon
							size={20}
							class="shrink-0 text-accent-text transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none"
							aria-hidden="true"
						/>
					</summary>
					<p class="max-w-[62ch] pb-6 text-fg-muted">{faq.answer}</p>
				</details>
			{/each}
		</div>
	</div>
</section>
