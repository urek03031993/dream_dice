<script lang="ts">
	import { resolve } from '$app/paths';
	import { KYC_STATUS_LABELS } from '$lib/utils/format';

	let { data } = $props();
	const p = $derived(data.profile);
	const ready = $derived(
		p.accountStatus === 'active' && p.kycStatus === 'verified' && p.hasCurrentConsent
	);
</script>

<div class="grid gap-6 md:grid-cols-2">
	<section class="card">
		<h2 class="text-2xl">Hola{p.fullName ? `, ${p.fullName.split(' ')[0]}` : ''}</h2>
		<p class="mt-2 text-fg-muted">{p.email}</p>
		<dl class="mt-6 space-y-3 text-sm">
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Cuenta</dt>
				<dd>
					{p.accountStatus === 'active'
						? 'Activa'
						: p.accountStatus === 'frozen'
							? 'Suspendida por revisión'
							: 'Cerrada'}
				</dd>
			</div>
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Identidad</dt>
				<dd>{KYC_STATUS_LABELS[p.kycStatus]}</dd>
			</div>
			<div class="flex justify-between gap-4">
				<dt class="text-fg-muted">Términos vigentes</dt>
				<dd>{p.hasCurrentConsent ? 'Aceptados' : 'Pendientes'}</dd>
			</div>
		</dl>
	</section>
	<section class="card">
		<h2 class="text-2xl">{ready ? 'Ya podés comprar' : 'Para poder comprar'}</h2>
		{#if ready}
			<p class="mt-3 text-fg-muted">
				Tu cuenta está verificada. Elegí tus números en la rifa abierta.
			</p>
			<a class="btn-primary mt-6" href={resolve('/')}>Ver la rifa</a>
		{:else}
			<ul class="mt-4 list-disc space-y-2 pl-5 text-fg-muted">
				{#if p.kycStatus !== 'verified'}<li>
						<a class="link" href={resolve('/cuenta/verificacion')}>Verificá tu identidad</a> con tu
						cédula ({KYC_STATUS_LABELS[p.kycStatus].toLowerCase()}).
					</li>{/if}
				{#if !p.hasCurrentConsent}<li>
						<a class="link" href={resolve('/cuenta/datos')}>Aceptá los términos vigentes</a>.
					</li>{/if}
				{#if p.accountStatus !== 'active'}<li>
						Tu cuenta no está activa. Escribinos por WhatsApp.
					</li>{/if}
			</ul>
		{/if}
	</section>
</div>
<form method="POST" action={resolve('/salir')} class="mt-8">
	<button class="btn-secondary">Cerrar sesión</button>
</form>
