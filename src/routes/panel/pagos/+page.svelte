<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime, formatMoney, METHOD_LABELS } from '$lib/utils/format';

	let { data, form } = $props();
	let method = $state('redpagos');
	const mapping = $derived(data.mappings[method as keyof typeof data.mappings]);
</script>

<FormMessage {form} />
<section>
	<h2 class="text-2xl">Cola de conciliación</h2>
	<p class="mt-1 text-sm text-fg-muted">
		Compará el comprobante declarado con el dinero recibido. Nadie puede conciliar su propia compra.
	</p>
	{#if data.queue.length === 0}<p class="mt-4 text-fg-muted">
			No hay comprobantes pendientes.
		</p>{/if}
	<ul class="mt-4 space-y-4">
		{#each data.queue as d (d.id)}
			<li class="card grid gap-4 md:grid-cols-[1fr_auto]">
				<div class="text-sm">
					<p class="text-base">
						Orden <strong>{d.order.reference}</strong> · {d.order.buyer} · total {formatMoney(
							d.order.total,
							d.order.currency
						)}
					</p>
					<p class="mt-1">
						{METHOD_LABELS[d.method]} · ref. <strong>{d.reference}</strong> · {formatMoney(
							d.amount,
							d.order.currency
						)} · pagado {d.paidOn}{d.phone ? ` · ${d.phone}` : ''}
					</p>
					<p class="mt-1 text-fg-muted">Reserva hasta {formatDateTime(d.order.expiresAt)}</p>
					{#if d.receiptUrl}<a
							class="link mt-1 inline-block"
							href={d.receiptUrl}
							target="_blank"
							rel="noopener noreferrer">Ver comprobante</a
						>{/if}
				</div>
				{#if d.order.mine}<p class="text-sm text-fg-muted">
						Es tu compra: otra persona la concilia.
					</p>{:else}
					<form
						method="POST"
						action="?/review"
						use:enhance
						class="flex flex-wrap items-start gap-2"
					>
						<input type="hidden" name="declaration_id" value={d.id} />
						<input
							class="input max-w-52"
							name="reason"
							placeholder="Motivo si rechazás"
							aria-label="Motivo de rechazo"
						/>
						<button class="btn-primary" name="approve" value="true">Aprobar</button>
						<button class="btn-secondary" name="approve" value="false">Rechazar</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
</section>

<section class="card mt-10">
	<h2 class="text-2xl">Importar extracto (CSV)</h2>
	<p class="mt-1 text-sm text-fg-muted">
		Referencia y monto exactos dentro de la ventana de la orden se aprueban solos; las coincidencias
		parciales las confirma otra persona; lo no identificado va a la cuenta de cobros no
		identificados.
	</p>
	<form
		method="POST"
		action="?/import"
		enctype="multipart/form-data"
		use:enhance
		class="mt-4 grid gap-3 sm:grid-cols-3"
	>
		<div class="flex flex-col gap-1.5">
			<label for="method" class="text-sm font-medium">Origen</label><select
				id="method"
				name="method"
				class="input"
				bind:value={method}
				>{#each data.methods as m (m)}<option value={m}>{METHOD_LABELS[m]}</option>{/each}</select
			>
		</div>
		<Field label="Columna referencia" name="reference" value={mapping.reference} />
		<Field label="Columna monto" name="amount" value={mapping.amount} />
		<Field label="Columna fecha" name="date" value={mapping.date} />
		<Field label="Columna cédula (opcional)" name="document" value={mapping.document ?? ''} />
		<Field label="Archivo CSV" name="statement" type="file" accept=".csv,text/csv" required />
		<div><button class="btn-primary">Importar</button></div>
	</form>
</section>

<section class="mt-10">
	<h2 class="text-2xl">Líneas a resolver</h2>
	<div class="mt-4 overflow-x-auto">
		<table class="data-table">
			<thead
				><tr
					><th>Origen</th><th>Referencia</th><th>Monto</th><th>Fecha</th><th>Estado</th><th
						>Notas</th
					><th></th></tr
				></thead
			>
			<tbody>
				{#each data.lines as l (l.id)}
					<tr>
						<td>{METHOD_LABELS[l.method]}</td><td>{l.reference}</td><td
							>{formatMoney(l.amount, l.currency)}</td
						><td>{l.paidOn}</td><td><span class="badge">{l.status}</span></td><td
							class="text-xs text-fg-muted">{l.notes}</td
						>
						<td>
							{#if l.status === 'partial_match'}
								{#if l.mine}<span class="text-xs text-fg-muted">Importada por vos</span>{:else}
									<form method="POST" action="?/confirm" use:enhance class="flex gap-1">
										<input type="hidden" name="line_id" value={l.id} /><input
											type="hidden"
											name="reason"
											value="Rechazada en conciliación"
										/><button class="link text-xs" name="approve" value="true">Confirmar</button
										><button class="link text-xs" name="approve" value="false">Rechazar</button>
									</form>
								{/if}
							{/if}
						</td>
					</tr>
				{:else}<tr><td colspan="7" class="text-fg-muted">Nada pendiente.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</section>

<section class="card mt-10 max-w-xl">
	<h2 class="text-2xl">Simular reembolso o contracargo</h2>
	<form method="POST" action="?/reverse" use:enhance class="mt-4 flex flex-wrap gap-2">
		<input
			class="input max-w-52"
			name="order_reference"
			placeholder="ORD-…"
			aria-label="Referencia de la orden"
			required
		/>
		<button class="btn-secondary" name="outcome" value="refunded">Reembolso</button>
		<button class="btn-secondary" name="outcome" value="chargeback">Contracargo</button>
	</form>
</section>

{#if data.imports.length}
	<section class="mt-10">
		<h2 class="text-xl">Importaciones recientes</h2>
		<ul class="mt-3 space-y-1 text-sm text-fg-muted">
			{#each data.imports as i (i.id)}<li>
					{formatDateTime(i.createdAt)} · {METHOD_LABELS[i.method]} · {i.filename} · {i.lines} líneas
				</li>{/each}
		</ul>
	</section>
{/if}
