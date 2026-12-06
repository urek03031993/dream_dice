<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AppShell from '$lib/components/app/AppShell.svelte';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { data, form } = $props();
	const values = $derived((form && 'values' in form ? form.values : {}) as Record<string, string>);
	const details = $derived(
		(form && 'details' in form ? form.details : {}) as Record<string, string>
	);
</script>

<AppShell title="Crear tu cuenta" eyebrow="Registro">
	{#if form && 'success' in form && form.success}
		<FormMessage {form} />
	{:else}
		<form method="POST" use:enhance class="grid max-w-2xl gap-5 sm:grid-cols-2">
			<input type="hidden" name="terms_version" value={data.termsVersion} />
			<input type="hidden" name="privacy_version" value={data.privacyVersion} />
			<input type="hidden" name="country_code" value="UY" />
			<div class="sm:col-span-2">
				<Field
					label="Nombre completo"
					name="full_name"
					autocomplete="name"
					required
					value={values.full_name ?? ''}
					error={details.full_name}
				/>
			</div>
			<Field
				label="Email"
				name="email"
				type="email"
				autocomplete="email"
				required
				value={values.email ?? ''}
				error={details.email}
			/>
			<Field
				label="Celular"
				name="phone"
				type="tel"
				autocomplete="tel"
				placeholder="099 123 456"
				required
				value={values.phone ?? ''}
				error={details.phone}
			/>
			<Field
				label="Fecha de nacimiento"
				name="date_of_birth"
				type="date"
				required
				value={values.date_of_birth ?? ''}
				help="Tenés que ser mayor de 18 años."
				error={details.date_of_birth}
			/>
			<Field
				label="Contraseña"
				name="password"
				type="password"
				autocomplete="new-password"
				minlength={10}
				required
				help="Mínimo 10 caracteres."
				error={details.password}
			/>
			<div class="space-y-3 text-sm sm:col-span-2">
				<label class="flex items-start gap-3">
					<input type="checkbox" name="accept" required class="mt-1" />
					<span
						>Acepto los <a class="link" href={resolve('/legal/terminos')}>términos y condiciones</a>
						y la <a class="link" href={resolve('/legal/privacidad')}>política de privacidad</a>
						(versión {data.termsVersion}).</span
					>
				</label>
				<label class="flex items-start gap-3">
					<input type="checkbox" name="marketing_consent" class="mt-1" />
					<span>Quiero recibir novedades de próximas rifas (opcional).</span>
				</label>
			</div>
			<div class="sm:col-span-2">
				<button class="btn-primary">Crear cuenta</button>
				<FormMessage {form} />
				<p class="mt-4 text-sm text-fg-muted">
					¿Ya tenés cuenta? <a class="link" href={resolve('/ingresar')}>Ingresá</a>
				</p>
			</div>
		</form>
	{/if}
</AppShell>
