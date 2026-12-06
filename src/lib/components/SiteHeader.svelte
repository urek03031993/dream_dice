<script lang="ts">
	import { useRaffle } from '$lib/content/live';

	const raffle = useRaffle();
	import BrandMark from './BrandMark.svelte';
	import BuyButton from './BuyButton.svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	const links = [
		{ href: '/#premios', label: 'Premios' },
		{ href: '/#como-participar', label: 'Cómo participar' },
		{ href: '/#preguntas', label: 'Preguntas' }
	];
</script>

<a
	href="#contenido"
	class="btn-primary sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-header)"
>
	Saltar al contenido
</a>

<header
	class="sticky top-0 z-(--z-header) h-(--header-h) border-b border-line bg-ink/85 backdrop-blur-md"
>
	<div class="shell flex h-full items-center justify-between gap-6">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- landing anchor -->
		<a href="/#inicio" class="text-2xl" aria-label="{raffle.brand}, inicio">
			<BrandMark />
		</a>

		<nav aria-label="Principal" class="hidden md:block">
			<ul class="flex items-center gap-8 text-sm text-fg-muted">
				{#each links as link (link.href)}
					<li>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- in-page anchor -->
						<a href={link.href} class="transition-colors hover:text-accent-text">{link.label}</a>
					</li>
				{/each}
			</ul>
		</nav>

		<div class="flex items-center gap-4">
			<a
				href={resolve('/cuenta')}
				class="hidden text-sm text-fg-muted hover:text-accent-text sm:inline"
				>{page.data.user ? 'Mi cuenta' : 'Ingresar'}</a
			>
			<BuyButton compact />
		</div>
	</div>
</header>
