<script lang="ts">
	import { enhance } from '$app/forms';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, formatMoney } from '$lib/utils/format';

	let { data, form } = $props();
</script>

<div class="flex flex-wrap gap-3">
	<form method="POST" action="?/chain" use:enhance>
		<button class="btn-secondary">Verificar cadena de auditoría</button>
	</form>
	<form method="POST" action="?/ledger" use:enhance>
		<button class="btn-secondary">Verificar balance contable</button>
	</form>
</div>
<FormMessage {form} />

<section class="mt-8">
	<h2 class="text-2xl">Saldos por cuenta</h2>
	<table class="data-table mt-4 max-w-2xl">
		<thead><tr><th>Cuenta</th><th>Moneda</th><th>Saldo (debe − haber)</th></tr></thead>
		<tbody
			>{#each data.balances as b (b.accountCode + b.currency)}<tr
					><td>{b.accountCode}</td><td>{b.currency}</td><td class="tabular-nums"
						>{formatMoney(b.balance, b.currency)}</td
					></tr
				>{:else}<tr><td colspan="3" class="text-fg-muted">Sin movimientos.</td></tr>{/each}</tbody
		>
	</table>
</section>

<section class="mt-10">
	<h2 class="text-2xl">Últimos eventos</h2>
	<div class="mt-4 overflow-x-auto">
		<table class="data-table">
			<thead
				><tr><th>#</th><th>Acción</th><th>Objeto</th><th>Actor</th><th>Fecha</th><th>Hash</th></tr
				></thead
			>
			<tbody
				>{#each data.events as e (e.sequence)}<tr
						><td class="tabular-nums">{e.sequence}</td><td>{e.action}</td><td class="text-xs"
							>{e.target}</td
						><td class="text-xs">{e.actorType} {e.actor}</td><td>{formatDateTime(e.at)}</td><td
							class="font-mono text-xs">{e.hash.slice(0, 12)}…</td
						></tr
					>{/each}</tbody
			>
		</table>
	</div>
</section>
