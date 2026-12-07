<script>
// The list of games, each with a preview of what it looks like.

import PemdasPreview from './PemdasPreview.svelte';
import Knight from './polytopia-calculator/lib/img/Attackers/Knight.png';
import Giant from './polytopia-calculator/lib/img/Defenders/Giant.png';
import paths from './risk/paths.json';
import riskState from './risk/risk_state.json';

const obelisk = String.raw`                               ╱╲
                               ||
________ ___.          .__     ||          ____  __.
\_____  \\_ |__   ____ |  |    ||    _____|    |/ _|
 /   |   \| __ \_/ __ \|  |    ||   /  ___/      <
/    |    \ \_\ \  ___/|  |__ |  |  \___ \|    |  \
\_______  /___  /\___  >____/_|__|_/____  >____|__ \
        \/    \/     \/     ╱______╲    \/        \/`;

// Two octaves of keys.
const whites = 14;
const blacks = [0, 1, 3, 4, 5, 7, 8, 10, 11, 12]; // white-key index each black key follows

const games = [
	{ title: 'Dungeon World', href: '/games/dungeon-world', preview: 'dw' },
	{ title: 'PEMDAS Blaster Clone', href: '/games/pemdas', preview: 'pemdas' },
	{ title: 'Perfect Pitch Trainer', href: '/games/perfect-pitch', preview: 'piano' },
	{
		title: 'Polytopia Damage Calculator',
		href: '/games/polytopia-calculator',
		preview: 'polytopia',
	},
	{ title: 'Risk', href: '/games/risk', preview: 'risk' },
	{ title: 'Obelisk', href: '/games/obelisk', preview: 'obelisk' },
];
</script>

<ul class="games">
	{#each games as game}
		<li>
			<a href={game.href}>
				<div class="preview {game.preview}">
					{#if game.preview === 'dw'}
						<img src="/games/dungeon-world/art/character-creation.jpg" alt="" />
					{:else if game.preview === 'pemdas'}
						<PemdasPreview />
					{:else if game.preview === 'piano'}
						<svg viewBox="0 0 {whites * 20} 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
							{#each Array(whites) as _, i}
								<rect x={i * 20} y="0" width="20" height="100" fill="#f6f3ea" stroke="#222" />
							{/each}
							{#each blacks as i}
								<rect x={i * 20 + 13} y="0" width="13" height="62" fill="#151515" />
							{/each}
						</svg>
					{:else if game.preview === 'risk'}
						<svg viewBox="0 0 750 520" aria-hidden="true">
							<g transform="translate(-167.99651,-118.55507)">
								{#each Object.entries(paths) as [id, d]}
									<path {d} fill={riskState[id]?.owner ?? '#ccc'} stroke="#000" stroke-width="0.5" />
								{/each}
							</g>
						</svg>
					{:else if game.preview === 'polytopia'}
						<div class="army">
							{#each Array(5) as _, i}
								<img class="knight" src={Knight} alt="" style="left: {2 + i * 11}%; top: {i % 2 ? 4 : 20}%" />
							{/each}
							<img class="giant" src={Giant} alt="" />
						</div>
					{:else if game.preview === 'obelisk'}
						<pre>{obelisk}</pre>
					{/if}
				</div>
				<h2>{game.title}</h2>
			</a>
		</li>
	{/each}
</ul>

<style>
	.games {
		list-style: none;
		padding: 0 16px;
		margin: 0 auto;
		max-width: 1100px;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
		gap: 20px;
	}
	a {
		display: block;
		color: inherit;
		text-decoration: none;
		background: #2a2a2a;
		border-radius: 10px;
		overflow: hidden;
		transition: transform 0.15s, box-shadow 0.15s;
	}
	a:hover,
	a:focus-visible {
		transform: translateY(-3px);
		box-shadow: 0 6px 20px #0008;
	}
	h2 {
		margin: 0;
		padding: 12px 14px;
		font-size: 1.1rem;
	}
	li {
		min-width: 0;
	}
	.preview {
		container-type: inline-size;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		display: grid;
		place-items: center;
		background: #111;
	}
	.preview > img,
	.preview > svg {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.risk {
		background: #2a4f7a;
	}
	.piano {
		background: #3a2a1e;
		padding: 18px;
		box-sizing: border-box;
	}
	.polytopia {
		background: linear-gradient(#6ab0d8, #7fbf6a 70%);
	}
	.army {
		position: relative;
		width: 100%;
		height: 100%;
	}
	.knight {
		position: absolute;
		width: 18%;
	}
	.giant {
		position: absolute;
		right: 6%;
		bottom: 2%;
		width: 48%;
	}
	pre {
		margin: 0;
		font-family: 'Courier New', monospace;
		color: #e8d9a8;
		font-size: 2.6cqw;
		line-height: 1.15;
	}
</style>
