<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatDateTime, TICKET_STATUS_LABELS } from '$lib/utils/format';

	let { data } = $props();
</script>

{#if data.tickets.length === 0}
	<p class="text-fg-muted">Tus boletas aparecen acá cuando se confirma el pago.</p>
{:else}
	<ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
		{#each data.tickets as t (t.code)}
			<li class="card">
				<p class="text-sm text-fg-muted">{t.raffle}</p>
				<p class="gold-foil mt-2 font-display text-5xl tabular-nums">{t.number}</p>
				<p class="mt-2">
					<span class="badge {t.status === 'winner' ? 'badge-gold' : ''}"
						>{TICKET_STATUS_LABELS[t.status]}</span
					>
				</p>
				<p class="mt-3 text-sm text-fg-muted">Sorteo: {formatDateTime(t.drawAt)}</p>
				<a
					class="link mt-3 inline-block text-sm"
					href={resolve('/verificar/[code]', { code: t.code })}>Verificación pública</a
				>
			</li>
		{/each}
	</ul>
{/if}
