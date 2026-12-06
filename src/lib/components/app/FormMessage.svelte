<!-- Shows the result of a form action: a success notice or the error from the service. -->
<script lang="ts">
	interface Props {
		form?: object | null;
	}
	let { form }: Props = $props();
	const result = $derived((form ?? {}) as { message?: unknown; success?: unknown });
</script>

{#if typeof result.message === 'string' && result.message}
	<p
		class="mt-4 rounded-sm border border-accent-text px-4 py-3 text-sm text-accent-text"
		role="alert"
	>
		{result.message}
	</p>
{:else if typeof result.success === 'string' && result.success}
	<p class="mt-4 rounded-sm border border-line-strong px-4 py-3 text-sm" role="status">
		{result.success}
	</p>
{/if}
