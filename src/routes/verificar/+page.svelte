<script lang="ts">
	import AppShell from '$lib/components/app/AppShell.svelte';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { form } = $props();
</script>

<AppShell title="Verificar una boleta" eyebrow="Transparencia">
	<form method="POST" class="max-w-xl space-y-4">
		<Field
			label="Código de verificación"
			name="code"
			required
			help="Está en tu boleta digital, en Mi cuenta → Mis boletas."
		/>
		<button class="btn-primary">Verificar</button>
		<FormMessage {form} />
	</form>
</AppShell>
