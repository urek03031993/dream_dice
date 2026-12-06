<script lang="ts">
	import '@fontsource-variable/cormorant-garamond/wght.css';
	import '@fontsource-variable/cormorant-garamond/wght-italic.css';
	import '@fontsource-variable/hanken-grotesk/wght.css';
	import cormorantLatin from '@fontsource-variable/cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2?url';
	import cormorantItalicLatin from '@fontsource-variable/cormorant-garamond/files/cormorant-garamond-latin-wght-italic.woff2?url';
	import hankenLatin from '@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2?url';
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<!-- Preload the Latin subsets used above the fold to avoid a late font swap. -->
	<link rel="preload" href={cormorantLatin} as="font" type="font/woff2" crossorigin="anonymous" />
	<link
		rel="preload"
		href={cormorantItalicLatin}
		as="font"
		type="font/woff2"
		crossorigin="anonymous"
	/>
	<link rel="preload" href={hankenLatin} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

{@render children()}
