<script lang="ts">
	import { enhance } from '$app/forms';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { form } = $props();
</script>

<form method="POST" use:enhance class="max-w-md space-y-5">
	<Field
		label="Nueva contraseña"
		name="password"
		type="password"
		autocomplete="new-password"
		minlength={10}
		required
		help="Mínimo 10 caracteres."
	/>
	<button class="btn-primary">Guardar contraseña</button>
	<FormMessage {form} />
</form>
