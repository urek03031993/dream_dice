<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';
	import { KYC_STATUS_LABELS } from '$lib/utils/format';

	let { data, form } = $props();
	const status = $derived(data.profile.kycStatus);
</script>

<p class="max-w-[60ch] text-fg-muted">
	La regulación de juegos en Uruguay exige verificar la identidad y la mayoría de edad antes de
	comprar. Tu número de documento se guarda cifrado.
</p>
<p class="mt-4">
	<span class="badge {status === 'verified' ? 'badge-gold' : ''}">{KYC_STATUS_LABELS[status]}</span>
</p>
{#if status === 'rejected' && data.profile.kycRejectionReason}
	<p class="mt-3 text-sm text-accent-text">Motivo: {data.profile.kycRejectionReason}</p>
{/if}

{#if status === 'unverified' || status === 'rejected'}
	<form
		method="POST"
		enctype="multipart/form-data"
		use:enhance
		class="mt-8 grid max-w-2xl gap-5 sm:grid-cols-2"
	>
		<input type="hidden" name="country_code" value="UY" />
		<div class="flex flex-col gap-1.5">
			<label for="identity_document_type" class="text-sm font-medium">Documento</label>
			<select id="identity_document_type" name="identity_document_type" class="input">
				<option value="national_id">Cédula de identidad</option>
				<option value="passport">Pasaporte</option>
			</select>
		</div>
		<Field label="Número" name="identity_document_number" placeholder="1.234.567-8" required />
		<Field
			label="Fecha de nacimiento"
			name="date_of_birth"
			type="date"
			required
			value={data.profile.dateOfBirth ?? ''}
		/>
		<Field
			label="Foto del documento"
			name="identity_document"
			type="file"
			accept="image/jpeg,image/png,image/webp,application/pdf"
			required
			help="JPG, PNG o PDF, hasta 10 MB."
		/>
		<div class="sm:col-span-2">
			<button class="btn-primary">Enviar para revisión</button>
			<FormMessage {form} />
		</div>
	</form>
{:else}
	<FormMessage {form} />
{/if}
