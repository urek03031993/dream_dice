<script lang="ts">
	import AppShell from '$lib/components/app/AppShell.svelte';
	import { formatDrawDate, TICKET_STATUS_LABELS } from '$lib/utils/format';

	let { data } = $props();
</script>

<AppShell title="Boleta verificada" eyebrow={data.raffleName}>
	<div class="card max-w-lg">
		<p class="gold-foil font-display text-7xl tabular-nums">{data.ticketNumber}</p>
		<dl class="mt-6 space-y-2">
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Estado</dt>
				<dd>{TICKET_STATUS_LABELS[data.ticketStatus]}</dd>
			</div>
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Participa del sorteo</dt>
				<dd>{data.isEligible ? 'Sí' : 'Todavía no'}</dd>
			</div>
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Sorteo</dt>
				<dd>{formatDrawDate(data.officialDrawAt)}</dd>
			</div>
			{#if data.resultAnnounced}<div class="flex justify-between gap-4">
					<dt class="text-fg-muted">Resultado</dt>
					<dd>{data.isWinner ? '¡Ganadora!' : 'No ganadora'}</dd>
				</div>{/if}
		</dl>
	</div>
</AppShell>
