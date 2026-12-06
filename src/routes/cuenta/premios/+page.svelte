<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { formatDateTime } from '$lib/utils/format';

	let { data, form } = $props();
</script>

{#if data.awards.length === 0}
	<p class="text-fg-muted">Si alguno de tus números gana, el premio aparece acá para reclamarlo.</p>
{/if}
{#each data.awards as award (award.id)}
	<section class="card mb-6">
		<p class="eyebrow">{award.raffle}</p>
		<h2 class="mt-3 text-3xl">{award.prize}</h2>
		<p class="mt-2 text-fg-muted">
			Número ganador <strong class="gold-foil font-display text-2xl">{award.ticket}</strong>
		</p>
		{#if award.fulfilment}
			<p class="mt-4">
				Estado de la entrega: <span class="badge badge-gold"
					>{award.fulfilment.status === 'claimed'
						? 'Reclamado'
						: award.fulfilment.status === 'dispatched'
							? 'Enviado'
							: 'Entregado'}</span
				>
			</p>
			{#if award.fulfilment.tracking}<p class="mt-2 text-sm text-fg-muted">
					{award.fulfilment.carrier} · seguimiento {award.fulfilment.tracking}
				</p>{/if}
			{#if !award.fulfilment.receiptVerified}<p class="mt-2 text-sm">
					Para la entrega tenés que mostrar el comprobante original de tu pago (talón o
					transferencia).
				</p>{/if}
		{:else if award.status === 'announced'}
			<p class="mt-3 text-sm text-fg-muted">
				Reclamalo antes del {formatDateTime(award.deadline)}.
			</p>
			<form
				method="POST"
				action="?/claim"
				enctype="multipart/form-data"
				use:enhance
				class="mt-6 grid gap-4 sm:grid-cols-2"
			>
				<input type="hidden" name="award_id" value={award.id} />
				<Field label="Nombre de quien recibe" name="recipient_name" required />
				<Field label="Teléfono de contacto" name="contact_phone" type="tel" required />
				<div class="sm:col-span-2">
					<Field label="Dirección de entrega" name="delivery_address" required />
				</div>
				<div class="flex flex-col gap-1.5">
					<label for="delivery_country-{award.id}" class="text-sm font-medium">País</label>
					<select id="delivery_country-{award.id}" name="delivery_country" class="input">
						{#each award.countries as country (country)}<option value={country}
								>{country === 'UY' ? 'Uruguay' : country}</option
							>{/each}
					</select>
				</div>
				<Field
					label="Foto de tu documento"
					name="identity_document"
					type="file"
					accept="image/jpeg,image/png,image/webp,application/pdf"
					required
				/>
				<div class="sm:col-span-2"><button class="btn-primary">Reclamar premio</button></div>
			</form>
		{/if}
	</section>
{/each}
<FormMessage {form} />
