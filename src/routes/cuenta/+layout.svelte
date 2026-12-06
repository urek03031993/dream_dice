<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '$lib/components/app/AppShell.svelte';

	let { children } = $props();
	const nav = [
		{ href: resolve('/cuenta'), label: 'Resumen' },
		{ href: resolve('/cuenta/verificacion'), label: 'Verificar identidad' },
		{ href: resolve('/cuenta/ordenes'), label: 'Mis órdenes' },
		{ href: resolve('/cuenta/boletas'), label: 'Mis boletas' },
		{ href: resolve('/cuenta/premios'), label: 'Mis premios' },
		{ href: resolve('/cuenta/limites'), label: 'Límites y autoexclusión' },
		{ href: resolve('/cuenta/datos'), label: 'Mis datos' }
	];
	const titles: Record<string, string> = {
		'/cuenta': 'Mi cuenta',
		'/cuenta/verificacion': 'Verificar identidad',
		'/cuenta/ordenes': 'Mis órdenes',
		'/cuenta/boletas': 'Mis boletas',
		'/cuenta/premios': 'Mis premios',
		'/cuenta/limites': 'Límites y autoexclusión',
		'/cuenta/datos': 'Mis datos',
		'/cuenta/nueva-clave': 'Nueva contraseña'
	};
	const title = $derived(titles[page.url.pathname] ?? 'Orden');
</script>

<AppShell {title} eyebrow="Tu cuenta" {nav}>
	{@render children()}
</AppShell>
