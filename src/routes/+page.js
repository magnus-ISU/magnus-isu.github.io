export const load = async ({ fetch }) => {
	const posts = await fetch('/api/posts.json').then((r) => r.json());
	const total = await fetch('/api/posts/count').then((r) => r.json());
	return { posts, total };
};
