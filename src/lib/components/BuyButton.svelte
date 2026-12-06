<!--
  The page's single conversion action, same label everywhere ("Comprar número").
  With a raffle on sale it leads into the regulated purchase flow; without one
  (no database configured, or sales closed) it falls back to the support chat.
-->
<script lang="ts">
	import TicketIcon from 'phosphor-svelte/lib/TicketIcon';
	import WhatsappLogoIcon from 'phosphor-svelte/lib/WhatsappLogoIcon';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { useRaffle } from '$lib/content/live';
	import { buildWhatsAppLink, ticketMessage } from '$lib/utils/whatsapp';

	interface Props {
		compact?: boolean;
		class?: string;
	}

	let { compact = false, class: className = '' }: Props = $props();

	const raffle = useRaffle();
	// On the landing the live raffle decides; elsewhere, the layout's open raffle.
	const slug = $derived(
		raffle.purchase
			? raffle.purchase.open
				? raffle.purchase.slug
				: null
			: page.data.openRaffleSlug
	);
	const whatsapp = buildWhatsAppLink(raffle.whatsapp, ticketMessage(raffle.name));
</script>

{#if slug}
	<a
		href={resolve('/comprar/[slug]', { slug })}
		class="btn-primary {compact ? 'min-h-10 px-4 text-sm' : ''} {className}"
	>
		<TicketIcon size={compact ? 18 : 20} weight="fill" aria-hidden="true" />
		Comprar número
	</a>
{:else}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- external wa.me URL, not an app route -->
	<a
		href={whatsapp}
		target="_blank"
		rel="noopener noreferrer"
		class="btn-primary {compact ? 'min-h-10 px-4 text-sm' : ''} {className}"
	>
		<WhatsappLogoIcon size={compact ? 18 : 20} weight="fill" aria-hidden="true" />
		Comprar número
		<span class="sr-only">(abre WhatsApp)</span>
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/if}
