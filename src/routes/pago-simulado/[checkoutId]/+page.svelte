<script lang="ts">
	import AppShell from '$lib/components/app/AppShell.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatMoney } from '$lib/utils/format';

	let { data, form } = $props();
</script>

<AppShell title="Pasarela de demostración" eyebrow="Pago simulado">
	<div class="card max-w-lg">
		<p class="text-fg-muted">{data.raffle} · Orden {data.reference}</p>
		<p class="gold-foil mt-4 font-display text-5xl">{formatMoney(data.amount, data.currency)}</p>
		<p class="mt-4 text-sm text-fg-muted">
			Esta pasarela no cobra dinero: envía un webhook firmado igual que un proveedor real.
		</p>
		{#if data.orderStatus === 'pending_payment'}
			<div class="mt-6 flex flex-wrap gap-3">
				<form method="POST" action="?/approve">
					<button class="btn-primary">Aprobar pago</button>
				</form>
				<form method="POST" action="?/reject">
					<button class="btn-secondary">Rechazar pago</button>
				</form>
			</div>
		{:else}
			<p class="mt-6">Esta orden ya no está esperando pago.</p>
		{/if}
		<FormMessage {form} />
	</div>
</AppShell>
