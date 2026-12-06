<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatDrawDate, formatMoney, RAFFLE_STATUS_LABELS } from '$lib/utils/format';

	let { data } = $props();
	const max = $derived(Math.max(1, ...data.daily.map((d) => Number(d.total))));
	const tiles = $derived([
		{
			label: 'Ventas pagadas (30 días)',
			value: formatMoney(data.salesTotal),
			sub: `${data.salesCount} órdenes`
		},
		{
			label: 'Órdenes pendientes de pago',
			value: String(data.pendingOrders),
			sub: `${data.pendingDeclarations} comprobantes por conciliar`
		},
		{ label: 'Alertas abiertas', value: String(data.openAlerts), sub: 'AML y reembolsos tardíos' },
		{ label: 'Identidades por revisar', value: String(data.pendingKyc), sub: 'KYC pendiente' }
	]);
</script>

<ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
	{#each tiles as tile (tile.label)}
		<li class="card">
			<p class="text-sm text-fg-muted">{tile.label}</p>
			<p class="mt-2 font-display text-4xl tabular-nums">{tile.value}</p>
			<p class="mt-1 text-sm text-fg-muted">{tile.sub}</p>
		</li>
	{/each}
</ul>

<div class="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
	<section class="card">
		<h2 class="text-xl">Ventas por día (últimos 30 días)</h2>
		{#if data.daily.length === 0}
			<p class="mt-4 text-fg-muted">Sin ventas pagadas en el período.</p>
		{:else}
			<ul class="mt-6 flex h-40 items-end gap-1" aria-label="Ventas por día">
				{#each data.daily as day (day.day)}
					<li class="flex-1" title="{day.day}: {formatMoney(day.total)}">
						<div
							class="rounded-t-sm bg-accent"
							style:height="{(Number(day.total) / max) * 100}%"
						></div>
						<span class="sr-only">{day.day}: {formatMoney(day.total)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	<section class="card">
		<h2 class="text-xl">Próximo sorteo</h2>
		{#if data.nextDraw}
			<p class="mt-4 text-2xl">{data.nextDraw.name}</p>
			<p class="mt-1 text-fg-muted">
				{formatDrawDate(data.nextDraw.drawAt)} · {RAFFLE_STATUS_LABELS[data.nextDraw.status]}
			</p>
			<a
				class="link mt-4 inline-block"
				href={resolve('/panel/rifas/[id]', { id: data.nextDraw.id })}>Abrir rifa</a
			>
		{:else}
			<p class="mt-4 text-fg-muted">No hay sorteos programados.</p>
		{/if}
	</section>
</div>
