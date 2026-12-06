<!-- A real sequence, so numbering carries meaning here. -->
<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
</script>

<section
	id="como-participar"
	aria-labelledby="como-title"
	class="border-t border-line py-24 lg:py-32"
>
	<div class="shell">
		<p class="eyebrow">Cómo participar</p>
		<h2 id="como-title" class="mt-5 text-[2.5rem] leading-[1.05] sm:text-6xl">
			Tres pasos, <span class="gold-italic">todo por WhatsApp</span>.
		</h2>

		<ol class="steps mt-14 grid gap-10 md:grid-cols-3 md:gap-8">
			{#each raffle.steps as step, i (step.title)}
				<li class="relative">
					<span
						class="relative z-1 grid size-14 place-items-center border border-accent bg-ink font-display text-3xl leading-none text-accent-text lining-nums"
						aria-hidden="true"
					>
						{i + 1}
					</span>
					<h3 class="mt-6 text-2xl">{step.title}</h3>
					<p class="mt-2 max-w-[38ch] text-fg-muted">{step.body}</p>
				</li>
			{/each}
		</ol>

		<p class="mt-12 max-w-[60ch] text-fg-muted">
			{raffle.broadcast} el {raffle.drawDateShort}. Los ganadores se publican esa misma noche.
		</p>
	</div>
</section>

<style>
	/* Hairline joining the three numerals: the sequence reads as one path. */
	@media (width >= 48rem) {
		.steps {
			position: relative;
		}

		.steps::before {
			content: '';
			position: absolute;
			top: 1.75rem;
			left: 3.5rem;
			right: 0;
			height: 1px;
			background: linear-gradient(90deg, var(--color-accent), var(--color-line) 70%);
		}
	}
</style>
