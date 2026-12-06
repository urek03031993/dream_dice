<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AppShell from '$lib/components/app/AppShell.svelte';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { data, form } = $props();
</script>

<AppShell title="Ingresar" eyebrow="Tu cuenta">
	<form method="POST" use:enhance class="max-w-md space-y-5">
		<input type="hidden" name="next" value={data.next} />
		<Field
			label="Email"
			name="email"
			type="email"
			autocomplete="email"
			required
			value={form && 'email' in form ? String(form.email) : ''}
		/>
		<Field
			label="Contraseña"
			name="password"
			type="password"
			autocomplete="current-password"
			required
		/>
		<button class="btn-primary w-full sm:w-auto">Ingresar</button>
		<FormMessage {form} />
		<p class="text-sm text-fg-muted">
			¿No tenés cuenta? <a class="link" href={resolve('/registro')}>Registrate</a> ·
			<a class="link" href={resolve('/recuperar')}>Olvidé mi contraseña</a>
		</p>
	</form>
</AppShell>
