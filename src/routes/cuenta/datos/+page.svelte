<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Field from '$lib/components/app/Field.svelte';
	import FormMessage from '$lib/components/app/FormMessage.svelte';

	let { data, form } = $props();
	const p = $derived(data.profile);
</script>

<FormMessage {form} />
<div class="grid gap-6 lg:grid-cols-2">
	<form method="POST" action="?/contact" use:enhance class="card space-y-4">
		<h2 class="text-2xl">Datos de contacto</h2>
		<Field label="Nombre completo" name="full_name" value={p.fullName} />
		<Field label="Celular" name="phone" type="tel" value={p.phone} />
		<button class="btn-secondary">Guardar</button>
	</form>

	<form method="POST" action="?/consent" use:enhance class="card space-y-4">
		<h2 class="text-2xl">Términos y privacidad</h2>
		<input type="hidden" name="terms_version" value={data.versions.terms} />
		<input type="hidden" name="privacy_version" value={data.versions.privacy} />
		<p class="text-sm text-fg-muted">
			{p.hasCurrentConsent
				? `Aceptaste la versión vigente (${data.versions.terms}).`
				: `Hay una versión nueva (${data.versions.terms}) de los términos y la privacidad.`}
			Leé los <a class="link" href={resolve('/legal/terminos')}>términos</a> y la
			<a class="link" href={resolve('/legal/privacidad')}>privacidad</a>.
		</p>
		<label class="flex items-center gap-3 text-sm"
			><input type="checkbox" name="marketing_consent" checked={p.marketingConsent} /> Recibir novedades
			de próximas rifas</label
		>
		<button class="btn-secondary"
			>{p.hasCurrentConsent ? 'Guardar' : 'Aceptar la versión vigente'}</button
		>
	</form>

	<section class="card space-y-4">
		<h2 class="text-2xl">Descargar mis datos</h2>
		<p class="text-sm text-fg-muted">Un archivo JSON con tu perfil, órdenes, límites y reclamos.</p>
		<a
			class="btn-secondary"
			href={resolve('/api/v1/me/data-export')}
			download="mis-datos-dream-dice.json">Descargar</a
		>
	</section>

	<form method="POST" action="?/erase" use:enhance class="card space-y-4">
		<h2 class="text-2xl">Cerrar mi cuenta</h2>
		<p class="text-sm text-fg-muted">
			La cuenta se cierra al instante. Por la normativa contra el lavado de activos guardamos tus
			registros financieros durante el plazo legal y después anonimizamos tus datos personales.
		</p>
		<Field label="Escribí CERRAR para confirmar" name="confirm" autocomplete="off" />
		<button class="btn-secondary">Cerrar mi cuenta</button>
	</form>
</div>
