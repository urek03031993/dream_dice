<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
	import BrandMark from './BrandMark.svelte';
</script>

<footer class="border-t border-line py-10 text-sm text-fg-muted">
	<div class="shell flex flex-col gap-4 md:flex-row md:items-baseline md:justify-between">
		<p class="text-xl text-fg"><BrandMark size={20} /></p>
		<p class="max-w-[60ch]">{raffle.legal}</p>
		<p>
			WhatsApp
			<a
				class="link ml-1"
				href="https://wa.me/{raffle.whatsapp.replace(/\D/g, '')}"
				target="_blank"
				rel="noopener noreferrer">{raffle.whatsapp}</a
			>
		</p>
	</div>
</footer>
