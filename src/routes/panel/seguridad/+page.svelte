<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { data, form } = $props();
	const enrollment = $derived(form && 'enrollment' in form ? form.enrollment : null);
</script>

<p class="max-w-[62ch] text-fg-muted">
	El panel exige una sesión con segundo factor (TOTP), con una app como Google Authenticator,
	1Password o Authy. Supabase protege los códigos contra reutilización.
</p>

{#if data.aal === 'aal2'}
	<p class="card mt-6 max-w-lg">Tu sesión ya está verificada con segundo factor.</p>
{:else if enrollment}
	<div class="card mt-6 max-w-lg space-y-4">
		<h2 class="text-2xl">Escaneá el código</h2>
		<img
			src={enrollment.qrCode}
			alt="Código QR para la app de autenticación"
			width="200"
			height="200"
			class="bg-white rounded-sm p-2"
		/>
		<p class="text-sm text-fg-muted">
			O ingresá la clave manualmente: <code class="break-all">{enrollment.secret}</code>
		</p>
		<form method="POST" action="?/verify" use:enhance class="space-y-4">
			<input type="hidden" name="factor_id" value={enrollment.factorId} />
			<Field
				label="Código de 6 dígitos"
				name="code"
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength={6}
				required
			/>
			<button class="btn-primary">Activar y verificar</button>
		</form>
	</div>
{:else if data.enrolled}
	<form method="POST" action="?/verify" use:enhance class="card mt-6 max-w-lg space-y-4">
		<h2 class="text-2xl">Verificá tu sesión</h2>
		<Field
			label="Código de 6 dígitos"
			name="code"
			inputmode="numeric"
			autocomplete="one-time-code"
			maxlength={6}
			required
		/>
		<button class="btn-primary">Verificar</button>
	</form>
{:else}
	<form method="POST" action="?/enroll" use:enhance class="card mt-6 max-w-lg space-y-4">
		<h2 class="text-2xl">Activar segundo factor</h2>
		<button class="btn-primary">Empezar</button>
	</form>
{/if}
<FormMessage {form} />
