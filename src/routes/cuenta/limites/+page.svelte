<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, formatMoney } from '$lib/utils/format';

	let { data, form } = $props();
	const periods = [
		{ id: 'day', label: 'Diario (24 horas)' },
		{ id: 'week', label: 'Semanal (7 días)' },
		{ id: 'month', label: 'Mensual (30 días)' }
	] as const;
</script>

<p class="max-w-[62ch] text-fg-muted">
	Jugá con responsabilidad. Bajar un límite rige al instante; subirlo o quitarlo rige a las {data.delayHours}
	horas. Más información en
	<a class="link" href={resolve('/juego-responsable')}>juego responsable</a>.
</p>
<FormMessage {form} />

<section class="mt-8 grid gap-6 lg:grid-cols-3">
	{#each periods as period (period.id)}
		<form method="POST" action="?/limit" use:enhance class="card space-y-4">
			<input type="hidden" name="period" value={period.id} />
			<h2 class="text-xl">{period.label}</h2>
			<p class="text-sm text-fg-muted">
				Actual: {data.effective[period.id] ? formatMoney(data.effective[period.id]) : 'sin límite'}
			</p>
			<Field
				label="Nuevo límite en $U (vacío = sin límite)"
				name="amount"
				id="amount-{period.id}"
				inputmode="decimal"
			/>
			<button class="btn-secondary">Guardar</button>
		</form>
	{/each}
</section>
{#if data.pending.length}
	<ul class="mt-4 text-sm text-fg-muted">
		{#each data.pending as p (p.from + p.period)}<li>
				Cambio programado ({p.period}): {p.amount ? formatMoney(p.amount) : 'sin límite'} desde {formatDateTime(
					p.from
				)}
			</li>{/each}
	</ul>
{/if}

<section class="card mt-10 max-w-xl">
	<h2 class="text-2xl">Autoexclusión</h2>
	{#if data.exclusion}
		<p class="mt-3">
			Estás autoexcluido {data.exclusion.endsAt
				? `hasta el ${formatDateTime(data.exclusion.endsAt)}`
				: 'de forma permanente'}. No se puede acortar.
		</p>
	{:else}
		<p class="mt-3 text-fg-muted">
			Bloquea tus compras durante el período que elijas (mínimo {data.minDays} días). No se puede revertir
			antes de tiempo, y cancela tus órdenes sin pagar.
		</p>
		<form method="POST" action="?/exclude" use:enhance class="mt-6 space-y-4">
			<div class="flex flex-col gap-1.5">
				<label for="days" class="text-sm font-medium">Duración</label>
				<select id="days" name="days" class="input">
					<option value={data.minDays}>{data.minDays} días</option>
					<option value="90">90 días</option>
					<option value="180">6 meses</option>
					<option value="365">1 año</option>
					<option value="permanent">Permanente</option>
				</select>
			</div>
			<button class="btn-secondary">Autoexcluirme</button>
		</form>
	{/if}
</section>
