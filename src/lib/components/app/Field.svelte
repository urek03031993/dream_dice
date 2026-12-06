<!-- Labelled input with optional help and error text, wired with aria-describedby. -->
<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	interface Props extends HTMLInputAttributes {
		label: string;
		name: string;
		help?: string;
		error?: string;
	}
	let { label, name, help, error, id = name, ...rest }: Props = $props();
	const describedBy = $derived(
		[help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
	);
</script>

<div class="flex flex-col gap-1.5">
	<label for={id} class="text-sm font-medium">{label}</label>
	<input
		{id}
		{name}
		class="input"
		aria-describedby={describedBy}
		aria-invalid={error ? 'true' : undefined}
		{...rest}
	/>
	{#if help}<p id="{id}-help" class="text-sm text-fg-muted">{help}</p>{/if}
	{#if error}<p id="{id}-error" class="text-sm text-accent-text">{error}</p>{/if}
</div>
