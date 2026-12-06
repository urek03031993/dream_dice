<script lang="ts">
	import { enhance } from '$app/forms';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, formatMoney } from '$lib/utils/format';

	let { data, form } = $props();
	const KINDS: Record<string, string> = {
		aml_single_transaction: 'AML: operación única elevada',
		aml_rolling_volume: 'AML: volumen alto en 30 días',
		refund_after_eligibility: 'Reembolso tras el cierre',
		chargeback_after_eligibility: 'Contracargo tras el cierre',
		duplicate_payment_reference: 'Referencia de pago repetida',
		unidentified_receipt: 'Cobro no identificado'
	};
</script>

<form method="GET" class="flex gap-4 text-sm" aria-label="Filtro de alertas">
	{#each [['open', 'Abiertas'], ['dismissed', 'Descartadas'], ['reported', 'Reportadas']] as [id, label] (id)}
		<button
			name="estado"
			value={id}
			class={data.status === id ? 'text-accent-text' : 'text-fg-muted'}
			aria-pressed={data.status === id}>{label}</button
		>
	{/each}
</form>
<FormMessage {form} />
<ul class="mt-6 space-y-4">
	{#each data.alerts as a (a.id)}
		<li class="card text-sm">
			<p class="text-base">
				{KINDS[a.kind] ?? a.kind}{a.amount
					? ` · ${formatMoney(a.amount, a.currency || 'UYU')}`
					: ''}
			</p>
			<p class="mt-1 text-fg-muted">
				{formatDateTime(a.createdAt)} · <code class="text-xs">{JSON.stringify(a.details)}</code>
			</p>
			{#if a.status === 'open'}
				<form method="POST" action="?/resolve" use:enhance class="mt-3 flex flex-wrap gap-2">
					<input type="hidden" name="alert_id" value={a.id} />
					<input
						class="input max-w-80"
						name="note"
						placeholder="Nota de resolución"
						aria-label="Nota de resolución"
						required
					/>
					<button class="btn-secondary" name="status" value="dismissed">Descartar</button>
					<button class="btn-secondary" name="status" value="reported"
						>Reportar a la autoridad</button
					>
				</form>
			{:else}<p class="mt-2">Resolución: {a.note}</p>{/if}
		</li>
	{:else}<li class="text-fg-muted">Sin alertas.</li>{/each}
</ul>
