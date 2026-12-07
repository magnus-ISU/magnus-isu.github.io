<script>
import Pagination from '$lib/components/Pagination.svelte';
import PostsList from '$lib/components/PostsList.svelte';
import { siteDescription, siteTitle } from '$lib/config';
import GamesGallery from './games/GamesGallery.svelte';

let { data } = $props();
</script>

<svelte:head>
	<title>{siteTitle}</title>
	<meta data-key="description" name="description" content={siteDescription} />
</svelte:head>

<h1>Games</h1>

<GamesGallery />

<section class="blog">
	<h1>Blog</h1>
	<PostsList posts={data.posts} />
	<Pagination currentPage={1} totalPosts={data.total} />
</section>

<style>
	h1 {
		text-align: center;
	}
	.blog :global(a) {
		color: #8ab4f8;
	}
	.blog :global(a:visited) {
		color: #c58af9;
	}
	.blog {
		margin-top: 64px;
		padding: 0 16px;
	}
</style>
