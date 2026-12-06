<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import {
		formatDateTime,
		formatMoney,
		METHOD_LABELS,
		ORDER_STATUS_LABELS,
		TICKET_STATUS_LABELS
	} from '$lib/utils/format';

	let { data, form } = $props();
	const o = $derived(data.order);
	const pending = $derived(o.status === 'pending_payment');
	const declared = $derived(data.declarations.some((d) => d.status === 'pending'));
	const paymentNotice = $derived(page.url.searchParams.get('pago'));
</script>

<p class="text-fg-muted">
	{data.raffle.name} · Orden <strong class="text-fg">{o.reference}</strong>
</p>
<p class="mt-2">
	<span class="badge {o.status === 'paid' ? 'badge-gold' : ''}"
		>{ORDER_STATUS_LABELS[o.status]}</span
	>
	{#if data.payment}<span class="ml-2 text-sm text-fg-muted"
			>{METHOD_LABELS[data.payment.method ?? data.payment.provider]}</span
		>{/if}
</p>
{#if paymentNotice === 'pendiente' || (paymentNotice === 'ok' && pending)}
	<p class="mt-4 text-sm text-fg-muted" role="status">
		Estamos esperando la confirmación del pago. Actualizá en unos segundos.
	</p>
{/if}

<section class="mt-8 grid gap-6 lg:grid-cols-2">
	<div class="card">
		<h2 class="text-2xl">Tus números</h2>
		<ul class="mt-4 flex flex-wrap gap-3">
			{#each data.tickets as ticket (ticket.number)}
				<li class="rounded-sm border border-line-strong px-4 py-2 text-center">
					<span
						class="block font-display text-3xl tabular-nums {o.status === 'paid'
							? 'gold-foil'
							: ''}">{ticket.number}</span
					>
					<span class="text-xs text-fg-muted">{TICKET_STATUS_LABELS[ticket.status]}</span>
				</li>
			{/each}
		</ul>
		{#if o.status === 'paid'}
			<p class="mt-4 text-sm text-fg-muted">
				Verificá cada boleta en <a class="link" href={resolve('/cuenta/boletas')}>Mis boletas</a>.
			</p>
		{/if}
		<dl class="mt-6 space-y-2 text-sm">
			<div class="flex justify-between">
				<dt class="text-fg-muted">Total</dt>
				<dd>{formatMoney(o.total, o.currency)}</dd>
			</div>
			{#if pending}<div class="flex justify-between">
					<dt class="text-fg-muted">Reserva hasta</dt>
					<dd>{formatDateTime(o.expiresAt)}</dd>
				</div>{/if}
			{#if o.paidAt}<div class="flex justify-between">
					<dt class="text-fg-muted">Pagada</dt>
					<dd>{formatDateTime(o.paidAt)}</dd>
				</div>{/if}
		</dl>
	</div>

	{#if data.instructions}
		<div class="card">
			<h2 class="text-2xl">Cómo pagar en {data.instructions.label}</h2>
			<ol class="mt-4 list-decimal space-y-2 pl-5 text-fg-muted">
				{#each data.instructions.steps as step (step)}<li>{step}</li>{/each}
			</ol>
			<p class="mt-4 text-sm">
				Importe exacto: <strong>{formatMoney(o.total, o.currency)}</strong>. Pagá antes del {formatDateTime(
					o.expiresAt
				)}.
			</p>
			{#if !declared}
				<form
					method="POST"
					action="?/declare"
					enctype="multipart/form-data"
					use:enhance
					class="mt-6 space-y-4"
				>
					<h3 class="text-xl">Ya pagué: cargar comprobante</h3>
					<Field
						label="Número de comprobante o referencia"
						name="reference"
						required
						help="Está impreso en el talón o en el comprobante de la transferencia."
					/>
					<div class="grid gap-4 sm:grid-cols-2">
						<Field
							label="Importe pagado"
							name="amount"
							inputmode="decimal"
							required
							value={o.total}
						/>
						<Field label="Fecha del pago" name="paid_on" type="date" required />
					</div>
					<Field
						label="Foto del comprobante (opcional)"
						name="receipt"
						type="file"
						accept="image/jpeg,image/png,image/webp,application/pdf"
					/>
					<button class="btn-primary">Enviar comprobante</button>
				</form>
			{:else}
				<p class="mt-6 text-sm" role="status">
					Comprobante recibido. Lo estamos conciliando con el pago.
				</p>
			{/if}
		</div>
	{:else if pending && data.payment && data.payment.provider !== 'manual'}
		<div class="card">
			<h2 class="text-2xl">Pago pendiente</h2>
			<p class="mt-3 text-fg-muted">
				Tus números están reservados hasta {formatDateTime(o.expiresAt)}.
			</p>
			<form method="POST" action="?/pay" class="mt-6">
				<button class="btn-primary">Ir a pagar</button>
			</form>
		</div>
	{/if}
</section>

{#if data.declarations.length}
	<section class="mt-8">
		<h2 class="text-2xl">Comprobantes enviados</h2>
		<ul class="mt-4 space-y-2 text-sm">
			{#each data.declarations as d (d.createdAt)}
				<li>
					{d.reference} · {formatMoney(d.amount, o.currency)} · {d.paidOn} ·
					<span class="badge"
						>{d.status === 'pending'
							? 'En revisión'
							: d.status === 'approved'
								? 'Aprobado'
								: 'Rechazado'}</span
					>{#if d.reason}
						<span class="text-fg-muted">({d.reason})</span>{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if pending && !declared}
	<form method="POST" action="?/cancel" use:enhance class="mt-8">
		<button class="btn-secondary">Cancelar orden y liberar números</button>
	</form>
{/if}
<FormMessage {form} />
