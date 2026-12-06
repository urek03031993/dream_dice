<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, formatMoney, RAFFLE_STATUS_LABELS } from '$lib/utils/format';

	let { data, form } = $props();
</script>

<div class="overflow-x-auto">
	<table class="data-table">
		<thead><tr><th>Rifa</th><th>Estado</th><th>Precio</th><th>Sorteo</th></tr></thead>
		<tbody>
			{#each data.raffles as r (r.id)}
				<tr>
					<td
						><a class="link" href={resolve('/panel/rifas/[id]', { id: r.id })}>{r.name}</a><br
						/><span class="text-xs text-fg-muted">{r.slug}</span></td
					>
					<td><span class="badge">{RAFFLE_STATUS_LABELS[r.status]}</span></td>
					<td>{formatMoney(r.price, r.currency)}</td>
					<td>{formatDateTime(r.drawAt)}</td>
				</tr>
			{:else}
				<tr><td colspan="4" class="text-fg-muted">Todavía no hay rifas.</td></tr>
			{/each}
		</tbody>
	</table>
</div>

{#if data.operators.length && data.beneficiaries.length}
	<details class="card mt-10">
		<summary class="cursor-pointer text-xl">Nueva rifa (borrador)</summary>
		<form method="POST" action="?/create" use:enhance class="mt-6 grid gap-4 sm:grid-cols-2">
			<div class="flex flex-col gap-1.5">
				<label for="operator_id" class="text-sm font-medium">Operador</label><select
					id="operator_id"
					name="operator_id"
					class="input"
					>{#each data.operators as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select
				>
			</div>
			<div class="flex flex-col gap-1.5">
				<label for="beneficiary_id" class="text-sm font-medium">Beneficiario</label><select
					id="beneficiary_id"
					name="beneficiary_id"
					class="input"
					>{#each data.beneficiaries as o (o.id)}<option value={o.id}>{o.name}</option
						>{/each}</select
				>
			</div>
			<Field label="Nombre público" name="public_name" required />
			<Field
				label="Slug (URL)"
				name="public_slug"
				pattern="[a-z0-9-]+"
				required
				help="minúsculas y guiones"
			/>
			<div class="flex flex-col gap-1.5 sm:col-span-2">
				<label for="public_description" class="text-sm font-medium">Descripción</label><textarea
					id="public_description"
					name="public_description"
					class="input min-h-24 py-2"
					required></textarea>
			</div>
			<Field label="Precio por número" name="ticket_price" inputmode="decimal" required />
			<Field label="Moneda" name="currency" value="UYU" maxlength={3} />
			<Field
				label="Cantidad de números"
				name="total_ticket_capacity"
				type="number"
				value="10000"
				required
			/>
			<Field label="Cifras por número" name="ticket_digits" type="number" value="4" required />
			<Field label="Apertura de ventas" name="sales_open_at" type="datetime-local" />
			<Field label="Cierre de ventas" name="sales_close_at" type="datetime-local" required />
			<Field
				label="Sorteo oficial"
				name="official_draw_at"
				type="datetime-local"
				required
				help="Hora de Montevideo."
			/>
			<Field label="Países de entrega" name="allowed_delivery_countries" value="UY" />
			<Field label="Referencia regulatoria" name="regulatory_reference" />
			<div class="sm:col-span-2"><button class="btn-primary">Crear borrador</button></div>
		</form>
		<FormMessage {form} />
	</details>
{/if}
