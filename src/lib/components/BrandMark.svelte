<!--
  Logo: gold die face (five pips) + "Dream Dice" wordmark.
  Spec in docs/brand-guidelines.md §4. The mark is decorative; the wordmark is the name.
-->
<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();

	let { size = 22, class: className = '' }: { size?: number; class?: string } = $props();
</script>

<span class="inline-flex items-center gap-2.5 {className}">
	<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" class="shrink-0">
		<defs>
			<linearGradient id="dd-mark-gold" x1="0" y1="0" x2="1" y2="1">
				<stop offset="0" stop-color="#f1dca6" />
				<stop offset="0.5" stop-color="#d6b064" />
				<stop offset="1" stop-color="#8a6526" />
			</linearGradient>
		</defs>
		<rect x="1" y="1" width="22" height="22" rx="2" fill="url(#dd-mark-gold)" />
		<g fill="#15120d">
			<circle cx="6.5" cy="6.5" r="2" />
			<circle cx="17.5" cy="6.5" r="2" />
			<circle cx="12" cy="12" r="2" />
			<circle cx="6.5" cy="17.5" r="2" />
			<circle cx="17.5" cy="17.5" r="2" />
		</g>
	</svg>
	<span class="font-display leading-none font-semibold tracking-tight">{raffle.brand}</span>
</span>
