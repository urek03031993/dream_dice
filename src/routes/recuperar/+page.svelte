<script lang="ts">
	import { enhance } from '$app/forms';
	import AppShell from '$lib/components/app/AppShell.svelte';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { form } = $props();
</script>

<AppShell title="Recuperar contraseña" eyebrow="Tu cuenta">
	<form method="POST" use:enhance class="max-w-md space-y-5">
		<Field label="Email" name="email" type="email" autocomplete="email" required />
		<button class="btn-primary">Enviar enlace</button>
		<FormMessage {form} />
	</form>
</AppShell>
