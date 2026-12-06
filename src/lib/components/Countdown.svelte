<!--
  Time left until the draw. Ticks once per second; the numbers are re-rendered
  after mount so server and client clocks never leave stale digits on screen.
  No aria-live: announcing every second would be noise. The date stays readable
  as text in the <time> element.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
	import { getRemaining, pad2 } from '$lib/utils/countdown';

	let { class: className = '' }: { class?: string } = $props();

	const target = new Date(raffle.drawAt).getTime();
	let now = $state(Date.now());
	let mounted = $state(false);

	const remaining = $derived(getRemaining(target, now));
	const units = $derived([
		{ label: remaining.days === 1 ? 'día' : 'días', value: String(remaining.days) },
		{ label: 'horas', value: pad2(remaining.hours) },
		{ label: 'minutos', value: pad2(remaining.minutes) },
		{ label: 'segundos', value: pad2(remaining.seconds) }
	]);

	onMount(() => {
		now = Date.now();
		mounted = true;
		const id = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(id);
	});
</script>

<div class="border border-line bg-ink/70 p-5 backdrop-blur-sm sm:p-6 {className}">
	<p class="text-sm text-fg-muted">
		Sorteo el <time datetime={raffle.drawAt}>{raffle.drawDateLabel}, {raffle.drawTimeLabel}</time>
	</p>

	{#key mounted}
		{#if remaining.ended}
			<p class="mt-3 font-display text-3xl">
				El sorteo ya se realizó. Escríbenos para conocer los resultados.
			</p>
		{:else}
			<dl class="mt-4 grid grid-cols-4 divide-x divide-line">
				{#each units as unit (unit.label)}
					<div class="flex min-w-0 flex-col-reverse gap-1.5 px-2 first:pl-0 last:pr-0 sm:px-4">
						<dt class="text-sm text-fg-muted">{unit.label}</dt>
						<dd
							class="font-display text-4xl leading-none font-medium text-accent-text lining-nums tabular-nums sm:text-5xl"
						>
							{unit.value}
						</dd>
					</div>
				{/each}
			</dl>
		{/if}
	{/key}
</div>
