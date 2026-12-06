<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import AppShell from '$lib/components/app/AppShell.svelte';

	let { data, children } = $props();
	const staff = $derived(!!data.staffRole);
	const has = (...roles: string[]) => data.roles.some((r) => roles.includes(r));
	const nav = $derived(
		[
			{ href: resolve('/panel'), label: 'Inicio', show: true },
			{ href: resolve('/panel/rifas'), label: 'Rifas', show: data.roles.length > 0 },
			{
				href: resolve('/panel/pagos'),
				label: 'Pagos',
				show: staff || has('owner', 'finance', 'compliance')
			},
			{ href: resolve('/panel/jugadores'), label: 'Jugadores', show: staff },
			{
				href: resolve('/panel/cumplimiento'),
				label: 'Cumplimiento',
				show: staff || has('owner', 'compliance', 'auditor')
			},
			{
				href: resolve('/panel/auditoria'),
				label: 'Auditoría y libro contable',
				show: staff || has('owner', 'compliance', 'auditor', 'finance')
			},
			{
				href: resolve('/panel/organizaciones'),
				label: 'Organizaciones',
				show: staff || has('owner')
			},
			{ href: resolve('/panel/seguridad'), label: 'Seguridad', show: true }
		]
			.filter((item) => item.show && (data.mfaOk || item.href === resolve('/panel/seguridad')))
			.map(({ href, label }) => ({ href, label }))
	);
	const titles: Record<string, string> = {
		'/panel': 'Panel',
		'/panel/rifas': 'Rifas',
		'/panel/pagos': 'Pagos y conciliación',
		'/panel/jugadores': 'Jugadores',
		'/panel/cumplimiento': 'Cumplimiento',
		'/panel/auditoria': 'Auditoría y libro contable',
		'/panel/organizaciones': 'Organizaciones',
		'/panel/seguridad': 'Seguridad'
	};
	const title = $derived(titles[page.url.pathname] ?? 'Rifa');
</script>

<AppShell {title} eyebrow="Panel" {nav}>
	{@render children()}
</AppShell>
