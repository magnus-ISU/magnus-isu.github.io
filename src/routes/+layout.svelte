<!-- This is the global layout file; it "wraps" every page on the site. (Or more accurately: is the parent component to every page component on the site.) -->
<script>
import { onMount } from 'svelte';
import { fade } from 'svelte/transition';
import { preloadCode } from '$app/navigation';
import Footer from '$lib/components/Footer.svelte';
import { navItems } from '$lib/config';
import { siteTitle, siteURL } from '$lib/config.js';
import { currentPage, isMenuOpen } from '../lib/assets/js/store.js';

let { data, children } = $props();

const isDW = (p) => p?.startsWith('/games/dungeon-world');
let prevPath = $state('');
$effect(() => {
	prevPath = data.path;
});
const skipTransition = $derived(isDW(data.path) && isDW(prevPath));

const transitionIn = $derived(skipTransition ? { duration: 0 } : { delay: 150, duration: 150 });
const transitionOut = $derived(skipTransition ? { duration: 0 } : { duration: 100 });

/**
 * Updates the global store with the current path. (Used for highlighting
 * the current page in the nav, but could be useful for other purposes.)
 **/
$effect(() => {
	currentPage.set(data.path);
});

/**
 * This pre-fetches all top-level routes on the site in the background for faster loading.
 * https://kit.svelte.dev/docs/modules#$app-navigation-preloaddata
 *
 * Any route added in src/lib/config.js will be preloaded automatically. You can add your
 * own preloadData() calls here, too.
 **/
onMount(() => {
	const navRoutes = navItems.map((item) => item.route);
	preloadCode(...navRoutes);
});
</script>

<svelte:head>
	<link rel="stylesheet" href="/css/root.css" />
	<link
		rel="alternate"
		type="application/rss+xml"
		title={siteTitle}
		href="http://{siteURL}/api/rss.xml"
	/>
</svelte:head>

<div class="layout" class:open={$isMenuOpen}>
	{#key isDW(data.path) ? 'dw' : data.path}
		<main id="main" tabindex="-1" in:fade|global={transitionIn} out:fade|global={transitionOut}>
			{@render children?.()}
		</main>
	{/key}
	<!-- Dungeon World pages are an app of their own: no site footer. -->
	{#if !isDW(data.path)}
		<Footer />
	{/if}
</div>

<style>
	/* 100%, not 100vw: vw includes the vertical scrollbar, so 100vw is wider
	   than the page whenever one is showing and adds a horizontal scrollbar. */
	main {
		width: 100%;
		min-height: 100vh;
	}
</style>
