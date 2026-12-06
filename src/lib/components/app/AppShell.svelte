<!--
  Frame for the account area, auth pages and other app screens: the site header,
  a page title and an optional side navigation.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import SiteFooter from '../SiteFooter.svelte';
	import SiteHeader from '../SiteHeader.svelte';

	interface Props {
		title: string;
		eyebrow?: string;
		nav?: { href: string; label: string }[];
		children: Snippet;
	}
	let { title, eyebrow, nav, children }: Props = $props();
</script>

<svelte:head><title>{title} · Dream Dice</title></svelte:head>

<SiteHeader />

<main id="contenido" tabindex="-1" class="shell py-12 outline-none lg:py-16">
	{#if eyebrow}<p class="eyebrow">{eyebrow}</p>{/if}
	<h1 class="mt-4 text-4xl sm:text-5xl">{title}</h1>
	<div class="mt-10 grid gap-10 {nav ? 'lg:grid-cols-[14rem_1fr]' : ''}">
		{#if nav}
			<nav aria-label="Secciones de la cuenta">
				<ul class="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
					{#each nav as item (item.href)}
						{@const current = page.url.pathname === item.href}
						<li>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- hrefs come resolved from the layout -->
							<a
								href={item.href}
								aria-current={current ? 'page' : undefined}
								class="block rounded-sm px-3 py-2 text-sm {current
									? 'bg-surface text-accent-text'
									: 'text-fg-muted hover:text-fg'}">{item.label}</a
							>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
		<div class="min-w-0">{@render children()}</div>
	</div>
</main>

<SiteFooter />
