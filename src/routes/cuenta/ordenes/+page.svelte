<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatDateTime, formatMoney, ORDER_STATUS_LABELS } from '$lib/utils/format';

	let { data } = $props();
</script>

{#if data.orders.length === 0}
	<p class="text-fg-muted">Todavía no hiciste ninguna compra.</p>
{:else}
	<div class="overflow-x-auto">
		<table class="data-table">
			<thead
				><tr
					><th>Orden</th><th>Rifa</th><th>Números</th><th>Total</th><th>Estado</th><th>Fecha</th
					></tr
				></thead
			>
			<tbody>
				{#each data.orders as order (order.reference)}
					<tr>
						<td
							><a class="link" href={resolve('/cuenta/ordenes/[ref]', { ref: order.reference })}
								>{order.reference}</a
							></td
						>
						<td>{order.raffle}</td>
						<td>{order.tickets}</td>
						<td>{formatMoney(order.total, order.currency)}</td>
						<td
							><span class="badge {order.status === 'paid' ? 'badge-gold' : ''}"
								>{ORDER_STATUS_LABELS[order.status]}</span
							></td
						>
						<td>{formatDateTime(order.createdAt)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
