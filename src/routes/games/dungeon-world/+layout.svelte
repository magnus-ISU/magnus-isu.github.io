<script>
import { goto } from '$app/navigation';
import { page } from '$app/state';
import DriveSync from '$lib/components/DriveSync.svelte';
import { characterSheet } from '$lib/dw/characterSheet.svelte.js';
import { loadClassSheet } from '$lib/dw/classLoader.js';
import { diceHistory } from '$lib/dw/diceHistory.svelte.js';
import { monsterSections } from '$lib/dw/monsters.js';
import { contentIndex, navigation, pageArt } from '$lib/dw/navigation.js';
import { getSource, toggleSource } from '$lib/dw/sourcePreference.svelte.js';

let { children } = $props();

const charImage = $derived.by(() => {
	const lines = characterSheet.value.split('\n');
	// Character sheets (first line "Name, Class Level") keep the image on line 4;
	// plain documents without a comma keep it on line 2.
	const hasComma = (lines[0] || '').includes(',');
	return (hasComma ? lines[3] : lines[1])?.trim() || '';
});

const isCharSheet = $derived(page.url.pathname.replace(/\/$/, '').endsWith('/character-sheet'));

const knownMonsterSections = new Set(
	Object.values(contentIndex)
		.filter((e) => e.monsterSection)
		.map((e) => e.monsterSection),
);

const dynamicMonsterItems = monsterSections
	.filter((s) => !contentIndex[s.slug] && !knownMonsterSections.has(s.slug))
	.map((s) => ({
		title: s.name,
		slug: s.slug,
		render: 'monsters',
		monsterSection: s.slug,
		homebrew: true,
	}));

const mergedNavigation = navigation.map((cat) =>
	cat.category === 'Monsters' ? { ...cat, items: [...cat.items, ...dynamicMonsterItems] } : cat,
);
let scrolled = $state(false);
let sidebarOpen = $state(false);
let sidebarEl = $state();
let longPressTimer;
let isLongPress = false;

const currentSlug = $derived(
	page.url.pathname.replace('/games/dungeon-world/', '').replace(/\/$/, '') || 'introduction',
);

function isActive(item, slug) {
	if (slug === item.slug) return true;
	if (item.srdSlug && slug === item.srdSlug) return true;
	if (item.homebrewSlug && slug === item.homebrewSlug) return true;
	return false;
}

const allItems = $derived(mergedNavigation.flatMap((cat) => cat.items.filter((i) => !i.hidden)));

const pageTitle = $derived.by(() => {
	for (const item of allItems) {
		if (isActive(item, currentSlug)) return item.title;
	}
	return '';
});

let sidebarHasFocus = false;

function onSidebarKeydown(e) {
	if (!sidebarHasFocus) return;
	if (e.target.closest('input, textarea, select')) return;
	const key = e.key;
	const down = key === 'ArrowDown' || key === 'j';
	const up = key === 'ArrowUp' || key === 'k';
	if (!down && !up) return;
	e.preventDefault();
	const idx = allItems.findIndex((item) => isActive(item, currentSlug));
	const next = idx + (down ? 1 : -1);
	if (next < 0 || next >= allItems.length) return;
	sidebarOpen = false;
	goto(getHref(allItems[next])).then(() => {
		const li = sidebarEl?.querySelector('li.active');
		if (!li || !sidebarEl) return;
		const liRect = li.getBoundingClientRect();
		const navRect = sidebarEl.getBoundingClientRect();
		const boundary = navRect.height / 8;
		if (liRect.top < navRect.top + boundary || liRect.bottom > navRect.bottom - boundary) {
			li.scrollIntoView({ block: 'center', behavior: 'smooth' });
		}
	});
}

function getHref(item) {
	if (!item.srdSlug) return `/games/dungeon-world/${item.slug}`;
	return getSource(item.slug) === 'srd'
		? `/games/dungeon-world/${item.srdSlug}`
		: `/games/dungeon-world/${item.slug}`;
}

let longPressItem = null;
let longPressTarget = null;

function handleToggle(item, target, e) {
	e.preventDefault();
	e.stopPropagation();
	if (isLongPress) {
		isLongPress = false;
		return;
	}
	const singleOnly = e.shiftKey;
	toggleSource(item.slug, target, singleOnly);
	const slug = target === 'srd' ? item.srdSlug : item.slug;
	sidebarOpen = false;
	goto(`/games/dungeon-world/${slug}`);
}

function getArtUrl(slug) {
	const v = pageArt[slug];
	if (!v) return '';
	return typeof v === 'string' ? v : v.url;
}

function resolveClassItem(item) {
	if (item.srdSlug && getSource(item.slug) === 'srd') {
		return contentIndex[item.srdSlug] || item;
	}
	return item;
}

// "Gwen, Fighter 3" → "fighter"
const classOf = (text) =>
	(text.split('\n')[0].match(/,\s*(.+?)\s+\d+\s*$/)?.[1] ?? '').trim().toLowerCase();

// A class in the sidebar, long pressed or shift+clicked: with a blank sheet
// open on the character sheet page, a new character in it (a second Fighter
// too); otherwise your first character of that class, or else a new one. If
// that character is already open, another new one.
async function startSheet(item) {
	const resolved = resolveClassItem(item);
	const sheet = await loadClassSheet(resolved, getArtUrl(resolved.slug || item.slug));
	if (!sheet) return;
	const cls = classOf(sheet);
	// On the character sheet, already on a character of that class: another one.
	const onSheet = currentSlug === 'character-sheet';
	const another = onSheet && !!cls && classOf(characterSheet.value) === cls;
	const have =
		(onSheet && characterSheet.isEmpty) || another
			? undefined
			: Array.from({ length: characterSheet.slotCount }, (_, i) => i).find(
					(i) => cls && classOf(characterSheet.slotText(i)) === cls,
				);
	if (have !== undefined) characterSheet.switchTo(have);
	else {
		if (!characterSheet.isEmpty) characterSheet.addSlot();
		characterSheet.value = sheet;
	}
	if (currentSlug !== 'character-sheet') await goto('/games/dungeon-world/character-sheet');
}

function onPointerDown(e, item, category, toggleTarget) {
	if (e.shiftKey && !toggleTarget) {
		e.preventDefault();
		if (
			category === 'Classes' &&
			item?.file
		) {
			startSheet(item);
		}
		sidebarOpen = false;
		return;
	}

	isLongPress = false;
	longPressItem = item;
	longPressTarget = toggleTarget || null;
	longPressTimer = setTimeout(async () => {
		isLongPress = true;
		if (longPressTarget && longPressItem?.srdSlug) {
			toggleSource(longPressItem.slug, longPressTarget, true);
			const slug = longPressTarget === 'srd' ? longPressItem.srdSlug : longPressItem.slug;
			sidebarOpen = false;
			goto(`/games/dungeon-world/${slug}`);
		} else if (
			category === 'Classes' &&
			item?.file
		) {
			await startSheet(item);
			sidebarOpen = false;
		}
	}, 500);
}

function onPointerUp() {
	clearTimeout(longPressTimer);
}

async function handleNavClick(e, item, category) {
	if (isLongPress) {
		e.preventDefault();
		e.stopPropagation();
		isLongPress = false;
		return;
	}
	if (e.shiftKey) {
		e.preventDefault();
		e.stopPropagation();
		if (
			category === 'Classes' &&
			item.file
		) {
			await startSheet(item);
		}
		sidebarOpen = false;
		return;
	}
	sidebarOpen = false;
}

// Gestures are click and long press; shift+click is a long press. Long pressing
// a heading or an item copies its text, instead of whatever a click does there.
const COPYABLE = 'h1, h2, h3, h4, .copy-line, .code-block';
let copyTimer = null;
let copyStart = null;
let copyFired = false;

const copyTarget = (e) => {
	if (e.target.closest?.('button, input, textarea, select, a, .line-editor')) return null;
	return e.target.closest?.(COPYABLE) ?? null;
};

function copyFrom(el) {
	const text = el.dataset.copy ?? el.innerText.trim();
	navigator.clipboard?.writeText(text);
	el.classList.add('copied', 'lp-copied');
	clearTimeout(el._t);
	el._t = setTimeout(() => el.classList.remove('copied', 'lp-copied'), 1200);
}

function onCopyPointerDown(e) {
	copyFired = false;
	if (e.button !== 0) return;
	const el = copyTarget(e);
	if (!el) return;
	copyStart = { x: e.clientX, y: e.clientY };
	clearTimeout(copyTimer);
	copyTimer = setTimeout(() => {
		copyFired = true;
		copyFrom(el);
	}, 500);
}

function onCopyPointerMove(e) {
	if (!copyStart) return;
	const dx = e.clientX - copyStart.x;
	const dy = e.clientY - copyStart.y;
	if (dx * dx + dy * dy > 100) endCopyPress();
}

function endCopyPress() {
	clearTimeout(copyTimer);
	copyStart = null;
}

// The click that ends a long press, or a shift+click, copies and stops there.
function onCopyClickCapture(e) {
	if (copyFired) {
		copyFired = false;
		e.stopPropagation();
		e.preventDefault();
		return;
	}
	if (!e.shiftKey) return;
	const el = copyTarget(e);
	if (!el) return;
	e.stopPropagation();
	e.preventDefault();
	copyFrom(el);
}

// No right-click actions anywhere; but a long press on a touch screen fires
// this too, and its menu would cover what the long press does.
function onContextMenu(e) {
	if (e.pointerType === 'touch' || e.sourceCapabilities?.firesTouchEvents) e.preventDefault();
}

let loreTipEl = null;
let loreTipTarget = null;
let loreTipHide = null;
// A mouse drag that starts outside a tooltip is a text selection: it closes
// tooltips and opens none until the button is released.
let dragStart = null;
let dragging = false;

// The tooltip stays open while the mouse is over it, or text in it is
// selected, so its text can be selected and copied.
function hideLoreTipSoon() {
	clearTimeout(loreTipHide);
	loreTipHide = setTimeout(() => {
		const sel = window.getSelection?.();
		if (sel && !sel.isCollapsed && loreTipEl?.contains(sel.anchorNode)) return;
		if (loreTipEl?.matches(':hover') || loreTipTarget?.matches(':hover')) return;
		loreTipEl?.classList.remove('visible');
		loreTipTarget = null;
	}, 200);
}

function onLoreTipOver(e) {
	if (dragging) return;
	if (loreTipEl?.contains(e.target)) {
		clearTimeout(loreTipHide);
		return;
	}
	const target = e.target.closest?.('.lore-tip');
	if (!target) return;
	clearTimeout(loreTipHide);
	if (target === loreTipTarget && loreTipEl?.classList.contains('visible')) return;
	loreTipTarget = target;
	if (!loreTipEl) {
		loreTipEl = document.createElement('div');
		loreTipEl.className = 'lore-tooltip';
		document.body.appendChild(loreTipEl);
	}
	// Links in the tooltip, [text](https://…), are real links.
	loreTipEl.replaceChildren();
	const tip = target.dataset.tip;
	const linkRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
	let at = 0;
	for (const m of tip.matchAll(linkRe)) {
		loreTipEl.append(tip.slice(at, m.index));
		const a = document.createElement('a');
		a.href = m[2];
		a.textContent = m[1];
		a.target = '_blank';
		a.rel = 'noopener';
		loreTipEl.append(a);
		at = m.index + m[0].length;
	}
	loreTipEl.append(tip.slice(at));
	loreTipEl.classList.remove('visible');
	const rect = target.getBoundingClientRect();
	loreTipEl.style.left = '';
	loreTipEl.style.right = '';
	loreTipEl.style.top = '';
	loreTipEl.style.visibility = 'hidden';
	loreTipEl.style.opacity = '0';
	loreTipEl.style.display = 'block';
	requestAnimationFrame(() => {
		const tw = loreTipEl.offsetWidth;
		let left = rect.left + rect.width / 2 - tw / 2;
		if (left + tw > window.innerWidth - 8) left = window.innerWidth - 8 - tw;
		if (left < 8) left = 8;
		loreTipEl.style.left = left + 'px';
		// Above the text if it fits, else below; failing both, the side with
		// more room, kept on screen.
		const th = loreTipEl.offsetHeight;
		const vh = window.innerHeight;
		const above = rect.top - th - 6;
		const below = rect.bottom + 6;
		let top;
		if (above >= 8) top = above;
		else if (below + th <= vh - 8) top = below;
		else top = rect.top > vh - rect.bottom ? above : below;
		top = Math.max(8, Math.min(top, vh - 8 - th));
		loreTipEl.style.top = top + 'px';
		loreTipEl.style.visibility = '';
		loreTipEl.style.opacity = '';
		loreTipEl.classList.add('visible');
	});
}

function onDragMove(e) {
	if (!dragStart || dragging || !(e.buttons & 1)) return;
	if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 4) return;
	dragging = true;
	clearTimeout(loreTipHide);
	loreTipEl?.classList.remove('visible');
	loreTipTarget = null;
}

function onDragEnd() {
	dragStart = null;
	dragging = false;
}

function onLoreTipDown(e) {
	if (e.pointerType === 'mouse' && e.button === 0 && !loreTipEl?.contains(e.target))
		dragStart = { x: e.clientX, y: e.clientY };
	if (!loreTipEl || loreTipEl.contains(e.target) || e.target.closest?.('.lore-tip')) return;
	loreTipEl.classList.remove('visible');
	loreTipTarget = null;
}

function onLoreTipOut(e) {
	if (!loreTipEl) return;
	if (loreTipEl.contains(e.target) || e.target.closest?.('.lore-tip')) hideLoreTipSoon();
}
</script>

<svelte:window onscroll={() => { scrolled = window.scrollY > 0; }} onkeydown={onSidebarKeydown} onclick={(e) => { if (!sidebarEl?.contains(e.target)) sidebarHasFocus = false; }} onpointerover={onLoreTipOver} onpointerout={onLoreTipOut} onpointerdown={onLoreTipDown} onpointermove={onDragMove} onpointerup={onDragEnd} onpointercancel={onDragEnd} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="dw-layout" oncontextmenu={onContextMenu}>
	<button
		class="sidebar-toggle"
		class:hide={sidebarOpen}
		onclick={() => (sidebarOpen = true)}
		aria-label="Toggle navigation"
	>
		<span class="hamburger"></span>
	</button>

	<div class="backdrop" class:open={sidebarOpen} onclick={() => (sidebarOpen = false)} role="presentation"></div>

	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<nav class="dw-sidebar" class:open={sidebarOpen} bind:this={sidebarEl} onclick={() => { sidebarHasFocus = true; }}>
		<h2><a href="/games/dungeon-world/">{isCharSheet ? 'Character Sheet' : scrolled && pageTitle ? pageTitle : 'Dungeon World'}</a></h2>
		{#each mergedNavigation as category}
			<details open={['Playing', 'Classes', 'Spells'].includes(category.category)}>
				<summary>{category.category}</summary>
				<ul>
					{#each category.items.filter(i => !i.hidden) as item}
						<li class:active={isActive(item, currentSlug)}>
							<a
								href={getHref(item)}
								onclick={(e) => handleNavClick(e, item, category.category)}
								onpointerdown={(e) => onPointerDown(e, item, category.category)}
								onpointerup={onPointerUp}
								onpointercancel={onPointerUp}
							>
								{item.title}
							</a>
							{#if item.homebrew && !item.srdSlug}
								<span class="hb">HB</span>
							{/if}
							{#if item.srdSlug}
								<span class="source-toggle">
									<button
										class="toggle-opt"
										class:active={getSource(item.slug) === 'srd'}
										onpointerdown={(e) => onPointerDown(e, item, null, 'srd')}
										onpointerup={onPointerUp}
										onpointercancel={onPointerUp}
										onclick={(e) => handleToggle(item, 'srd', e)}
									>SRD</button>
									<button
										class="toggle-opt"
										class:active={getSource(item.slug) === 'hb'}
										onpointerdown={(e) => onPointerDown(e, item, null, 'hb')}
										onpointerup={onPointerUp}
										onpointercancel={onPointerUp}
										onclick={(e) => handleToggle(item, 'hb', e)}
									>HB</button>
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			</details>
		{/each}
		{#if diceHistory.entries.length > 0}
			<div class="dice-history">
				<summary>Dice History</summary>
				{#each diceHistory.entries as entry}
					<div class="dice-entry tier-{entry.tier}">
						<span class="dice-formula">{entry.formula}</span>
						<span class="dice-arrow">&rarr;</span>
						<span class="dice-breakdown">{entry.breakdown}</span>
						<span class="dice-total">= {entry.total}</span>
					</div>
				{/each}
			</div>
		{/if}
		<DriveSync />
		<div class="sidebar-spacer"></div>
	</nav>

	<main class="dw-content" onpointerdown={onCopyPointerDown} onpointermove={onCopyPointerMove} onpointerup={endCopyPress} onpointercancel={endCopyPress} onclickcapture={onCopyClickCapture}>
		{@render children?.()}
		<div class="content-spacer"></div>
	</main>
</div>

{#if isCharSheet && charImage}
	<div class="cs-bg-art">
		<img src={charImage} alt="" />
	</div>
{/if}

<style>
	/* Long pressed (or shift+clicked) and copied. */
	/* On a touch screen, holding still on text starts the system's selection
	   (and on iOS a link's callout), which cancels the press before it counts
	   as long. So what a long press does something with isn't selectable by
	   touch; with a mouse it still is. */
	@media (pointer: coarse) {
		.dw-layout :global(:is(h1, h2, h3, h4, .copy-line, .code-block, button, a)) {
			-webkit-user-select: none;
			user-select: none;
			-webkit-touch-callout: none;
		}
	}

	/* Green over everything inside, the pink of a [name](description) too. */
	.dw-content :global(.lp-copied),
	.dw-content :global(.lp-copied *) {
		color: #8f8 !important;
		border-color: #8f8;
		transition: color 0.15s;
	}

	.dw-layout, .dw-layout :global(*) {
		-webkit-tap-highlight-color: transparent;
	}

	.dw-layout :global(button:active),
	.dw-layout :global(a:active) {
		filter: brightness(1.3);
	}

	.dw-layout {
		display: grid;
		grid-template-columns: 260px 1fr;
		min-height: 100vh;
		width: 100%;
	}

	/* Sidebar */
	.dw-sidebar {
		background: #161616;
		border-right: 1px solid #333;
		padding: 0 0 1.5rem;
		position: sticky;
		top: 0;
		/* Padding inside the 100vh, or the sidebar alone overflows the page. */
		box-sizing: border-box;
		height: 100vh;
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: #444 #161616;
	}

	.dw-sidebar h2 {
		margin: 0 0 1rem;
		padding: 1.5rem 1rem 0.5rem;
		font-size: 1.1rem;
		position: sticky;
		top: 0;
		background: #161616;
		z-index: 1;
	}

	.dw-sidebar h2 a {
		color: #fff;
		text-decoration: none;
	}

	.dw-sidebar h2 a:hover {
		color: #aabbff;
	}

	details {
		margin-bottom: 0.25rem;
	}

	summary {
		cursor: pointer;
		padding: 0.4rem 1rem;
		font-size: 0.75rem;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #aabbff;
		list-style: none;
		user-select: none;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary::before {
		content: '+ ';
		font-family: monospace;
	}

	details[open] > summary::before {
		content: '- ';
	}

	ul {
		list-style: none;
		padding: 0;
		margin: 0 0 0.5rem;
	}

	li {
		display: flex;
		align-items: center;
		border-left: 3px solid transparent;
		transition: background 0.15s;
	}

	li a {
		flex: 1;
		min-width: 0;
		padding: 0.3rem 1rem 0.3rem 1.5rem;
		color: #ccc;
		text-decoration: none;
		font-size: 0.85rem;
		transition: color 0.15s;
	}

	li:hover {
		background: #1e1e1e;
	}

	li a:hover {
		color: #aabbff;
	}

	li.active {
		border-left-color: #ffaaaa;
		background: #1e1e1e;
	}

	li.active > a {
		color: #ffaaaa;
	}

	.hb {
		display: inline-block;
		background: #d4a847;
		color: #1e1e1e;
		padding: 0.05rem 0.35rem;
		border-radius: 2px;
		font-size: 0.6rem;
		font-weight: bold;
		letter-spacing: 0.03em;
		flex-shrink: 0;
		margin-right: 0.75rem;
	}

	/* Source toggle (HB/SRD switcher) */
	.source-toggle {
		display: inline-flex;
		background: #2a2a2a;
		border-radius: 2px;
		overflow: hidden;
		flex-shrink: 0;
		border: 1px solid #444;
		margin-right: 0.75rem;
	}

	.source-toggle .toggle-opt {
		padding: 0.05rem 0.3rem;
		font-size: 0.6rem;
		font-weight: bold;
		letter-spacing: 0.03em;
		color: #888;
		background: transparent;
		border: none;
		cursor: pointer;
		transition: background 0.15s, color 0.15s;
		font-family: inherit;
		-webkit-user-select: none;
		user-select: none;
	}

	.source-toggle .toggle-opt:first-child {
		border-right: 1px solid #444;
	}

	.source-toggle .toggle-opt:hover {
		color: #ccc;
		background: #333;
	}

	.source-toggle .toggle-opt.active {
		background: #d4a847;
		color: #1e1e1e;
	}

	.dice-history {
		border-top: 1px solid #333;
		padding: 0.5rem 0;
		margin-top: 0.5rem;
	}

	.dice-history summary {
		padding: 0.4rem 1rem;
		font-size: 0.75rem;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #aabbff;
		cursor: default;
	}

	.dice-entry {
		display: flex;
		gap: 0.5rem;
		padding: 0.15rem 1rem 0.15rem 1.5rem;
		font-size: 0.75rem;
		font-family: monospace;
		color: #888;
	}

	.dice-formula {
		color: #aaa;
		min-width: 7em;
	}

	.dice-arrow {
		color: #555;
	}

	.dice-breakdown {
		color: #ccc;
	}

	.dice-total {
		color: #888;
		margin-left: auto;
	}

	.dice-entry.tier-strong { color: #5aaa6a; }
	.dice-entry.tier-strong .dice-breakdown,
	.dice-entry.tier-strong .dice-total { color: #5aaa6a; }

	.dice-entry.tier-weak { color: #d4a847; }
	.dice-entry.tier-weak .dice-breakdown,
	.dice-entry.tier-weak .dice-total { color: #d4a847; }

	.dice-entry.tier-miss { color: #e05555; }
	.dice-entry.tier-miss .dice-breakdown,
	.dice-entry.tier-miss .dice-total { color: #e05555; }

	.dice-entry.tier-crit { color: #c4f; }
	.dice-entry.tier-crit .dice-breakdown,
	.dice-entry.tier-crit .dice-total { color: #c4f; }

	.dice-entry.tier-damage .dice-formula { color: #aaa; }
	.dice-entry.tier-damage .dice-breakdown { color: #ccc; }

	.sidebar-spacer {
		height: 50vh;
	}

	/* Content */
	.dw-content {
		padding: 2rem 2.5rem;
		max-width: 2000px;
		min-width: 0;
	}

	.content-spacer {
		height: 200vh;
	}

	/* Content typography */
	:global(.dw-article) {
		line-height: 1.7;
		color: #ddd;
	}

	:global(.dw-article h1) {
		font-size: 2rem;
		margin: 0 0 1.5rem;
		margin-left: -2.5rem;
		margin-right: -2.5rem;
		padding: 0.5rem 2.5rem;
		color: #fff;
		background: transparent;
	}

	:global(.dw-article h2) {
		font-size: 1.5rem;
		margin: 2.5rem 0 1rem;
		color: #fff;
		text-align: center;
	}

	:global(.dw-article h3) {
		font-size: 1.2rem;
		margin: 2rem 0 0.75rem;
		color: #eee;
		background: transparent;
		border: 1px solid #444;
		padding: 0.4rem 0.75rem;
		border-radius: 6px;
	}

	:global(.dw-article h4) {
		font-size: 1rem;
		margin: 1.5rem 0 0.5rem;
		color: #ddd;
	}

	:global(.dw-article p) {
		margin: 0 0 8px;
	}

	:global(.dw-article ul),
	:global(.dw-article ol) {
		margin: 0 0 1rem;
		padding-left: 1.5rem;
	}

	:global(.dw-article li) {
		margin-bottom: 0;
		line-height: 1.5;
	}

	/* Choice markup (see choices.js). Options carry data-cs only where they
	   can be picked (the character sheet); elsewhere they are plain text. */
	/* An inline list ("[A | B](?)"), italic or not: the prompt's colour, with
	   the open circle of an option between its options. */
	:global(.dw-article .choice-inline),
	:global(.dw-article .choice-sep) {
		color: #d4a847;
	}

	:global(.dw-article .choice-prompt:not(h1, h2, h3, h4, h5, h6)) {
		color: #d4a847;
	}

	:global(.dw-article .choice-opt[data-cs]) {
		cursor: pointer;
		border-radius: 3px;
		transition: background 0.12s, color 0.12s;
	}

	:global(.dw-article span.choice-opt[data-cs]:not(.choice-line)) {
		border-bottom: 1px dashed #806a2f;
	}

	:global(.dw-article .choice-line[data-cs]::before),
	:global(.dw-article :is(h3, h4, h5, h6).choice-opt[data-cs]::before) {
		content: '○ ';
		color: #d4a847;
		font-weight: normal;
	}

	:global(.dw-article .choice-line.choice-move[data-cs]::before),
	:global(.dw-article :is(h3, h4, h5, h6).choice-move[data-cs]::before) {
		content: '+ ';
	}

	:global(.dw-article li.choice-opt[data-cs]) {
		list-style-type: circle;
	}

	:global(.dw-article li.choice-opt[data-cs]::marker) {
		color: #d4a847;
	}

	:global(.dw-article .choice-opt[data-cs]:hover) {
		background: rgba(212, 168, 71, 0.18);
		color: #f0d890;
	}

	:global(.dw-article .lore-tip) {
		color: #e8b4bc;
		font-weight: bold;
		cursor: default;
		text-shadow: 0 0 4px rgba(255, 255, 255, 0.1);
	}

	:global(.lore-tooltip) {
		position: fixed;
		z-index: 2147483647;
		background: #1a1a1a;
		border: 1px solid #444;
		color: #ccc;
		font-weight: normal;
		padding: 0.4rem 0.7rem;
		border-radius: 4px;
		font-size: 0.85rem;
		line-height: 1.4;
		width: max-content;
		max-width: 280px;
		max-height: calc(100vh - 16px);
		overflow-y: auto;
		white-space: pre-line;
		pointer-events: none;
		user-select: text;
		-webkit-user-select: text;
		cursor: text;
		opacity: 0;
		transform: translateY(4px);
		transition: opacity 0.12s ease-out, transform 0.12s ease-out;
	}

	:global(.lore-tooltip a) {
		color: #e8b4bc;
	}

	:global(.dw-article .source-tip) {
		float: right;
		margin-left: 1em;
		font-weight: normal;
	}

	/* A citation too wide for its row drops below it; make the next row
	   start under the citation instead of beside it. flow-root keeps the
	   clear from also pushing past floats outside the paragraph. */
	:global(.dw-article p:has(.source-tip)) {
		display: flow-root;
	}

	:global(.dw-article p:has(.source-tip) br) {
		clear: right;
	}

	:global(.lore-tooltip.visible) {
		pointer-events: auto;
		opacity: 1;
		transform: translateY(0);
		transition: opacity 0.08s ease-out, transform 0.08s ease-out;
	}

	:global(.dw-article strong) {
		color: #fff;
	}

	:global(.dw-article em) {
		color: #bbb;
	}

	:global(.dw-article hr) {
		border: none;
		border-top: 1px solid #333;
		margin: 2rem 0;
	}

	/* Between two sets of columns in one section */
	:global(.dw-article hr.column-break) {
		border-top-color: #444;
		margin: 1.5rem 0;
	}

	:global(.dw-article blockquote) {
		border-left: 3px solid #d4a847;
		margin: 1rem 0;
		padding: 0.5rem 1rem;
		background: transparent;
		color: #ccc;
	}

	:global(.dw-article pre) {
		background: #111;
		padding: 1rem;
		border-radius: 4px;
		overflow-x: auto;
		margin: 1rem 0;
		font-size: 0.85rem;
	}

	:global(.dw-article code) {
		background: #2a2a2a;
		padding: 0.15em 0.35em;
		border-radius: 3px;
		font-size: 0.9em;
		color: #e8d4a0;
	}

	:global(.dw-article pre code) {
		background: transparent;
		padding: 0;
		color: #ccc;
	}

	:global(.dw-article table) {
		width: 100%;
		border-collapse: collapse;
		margin: 1rem 0;
	}

	:global(.dw-article th),
	:global(.dw-article td) {
		border: 1px solid #333;
		padding: 0.5rem 0.75rem;
		text-align: left;
	}

	:global(.dw-article th) {
		background: #222;
		color: #fff;
	}

	:global(.dw-article tr:nth-child(even)) {
		background: #1a1a1a;
	}

	:global(.dw-article a) {
		color: inherit;
		text-decoration: none;
	}

	:global(.dw-article a:hover) {
		text-decoration: underline;
	}

	:global(.dw-article .right-tag) {
		float: right;
		margin-left: 1em;
		font-weight: normal;
	}

	:global(.dw-article span[style*="float:right"]),
	:global(.dw-article .right-tag) {
		color: #999;
		font-size: 0.85em;
	}

	/* Dungeon Markdown blocks */
	:global(.dungeon-block) {
		margin: 1.5rem 0;
		border: 1px solid #333;
		border-radius: 6px;
		padding: 1rem;
		background: transparent;
		break-inside: avoid;
	}

	:global(pre.dungeon-map) {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.85rem;
		line-height: 1.4;
		margin: 0 auto 1rem;
		padding: 0.5rem 1rem;
		background: #1e1e1e;
		border: 3px solid #000;
		border-radius: 4px;
		overflow-x: auto;
		white-space: pre;
		color: #777;
		width: fit-content;
		max-width: calc(100% - 2rem);
		box-sizing: border-box;
		display: block;
		position: sticky;
		top: 0;
		z-index: 50;
		cursor: default;
	}

	:global(pre.dungeon-map),
	:global(pre.dungeon-map *) {
		cursor: default !important;
	}

	:global(.dungeon-room) {
		color: #ccc;
		/* Extend the highlight ~half a character into the gap on each side without
		   shifting any glyphs: the negative margin cancels the padding's effect on
		   layout, so monospace column alignment is preserved. */
		padding: 0 0.5ch;
		margin: 0 -0.5ch;
		border-radius: 3px;
		font-family: inherit;
		transition: background 0.12s, color 0.12s, box-shadow 0.12s;
		cursor: pointer !important;
	}

	:global(.dungeon-room:hover) {
		color: #fff;
		background: #2a2a2a;
	}

	:global(.dungeon-room.selected) {
		color: #1e1e1e;
		background: #d4a847;
		box-shadow: 0 0 6px #d4a84766;
	}

	:global(.dungeon-groups) {
		display: grid;
		grid-template-columns: 1fr;
	}

	:global(.dungeon-groups > .dungeon-group) {
		grid-area: 1 / 1;
		visibility: hidden;
		min-width: 0;
	}

	:global(.dungeon-groups > .dungeon-group.selected) {
		visibility: visible;
	}

	:global(.dungeon-group > :first-child) {
		margin-top: 0;
	}

	/* Link icon styles from blog */
	:global(.dw-article .icon-link) {
		position: relative;
	}

	:global(.dw-article .icon-link::before) {
		content: url('/link.svg');
		fill: currentColor;
		position: absolute;
		left: -1.2rem;
		width: 1rem;
		height: 1rem;
		top: 0;
		opacity: 0.2;
		transition: opacity 0.2s;
	}

	:global(.dw-article .icon-link:hover::before) {
		opacity: 1;
	}

	/* Mobile toggle button */
	.sidebar-toggle {
		display: none;
		position: fixed;
		top: 0.75rem;
		left: 0.75rem;
		z-index: 1001;
		background: #252525;
		border: 1px solid #444;
		border-radius: 4px;
		width: 2.5rem;
		height: 2.5rem;
		cursor: pointer;
		padding: 0;
		align-items: center;
		justify-content: center;
	}

	.hamburger {
		display: block;
		width: 1.2rem;
		height: 2px;
		background: #ddd;
		position: relative;
		transition: background 0.2s;
	}

	.hamburger::before,
	.hamburger::after {
		content: '';
		display: block;
		width: 1.2rem;
		height: 2px;
		background: #ddd;
		position: absolute;
		left: 0;
		transition: transform 0.2s;
	}

	.hamburger::before {
		top: -6px;
	}

	.hamburger::after {
		top: 6px;
	}

	.backdrop {
		display: none;
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		z-index: 999;
		opacity: 0;
		visibility: hidden;
		transition: opacity 0.25s ease, visibility 0.25s ease;
	}

	.backdrop.open {
		opacity: 1;
		visibility: visible;
	}

	/* Mobile */
	@media (max-width: 768px) {
		.dw-layout {
			grid-template-columns: 1fr;
		}

		.sidebar-toggle {
			display: flex;
		}

		.dw-sidebar {
			position: fixed;
			left: 0;
			top: 0;
			width: 280px;
			z-index: 1000;
			opacity: 0;
			visibility: hidden;
			transition: opacity 0.25s ease, visibility 0.25s ease;
		}

		.dw-sidebar.open {
			opacity: 1;
			visibility: visible;
		}

		.sidebar-toggle.hide {
			display: none;
		}

		.dw-sidebar h2 { font-size: 1.32rem; }
		summary { font-size: 0.9rem; }
		li a { font-size: 1.02rem; }
		.hb, .source-toggle .toggle-opt { font-size: 0.72rem; }

		.backdrop {
			display: block;
		}

		.dw-content {
			padding: 0 1rem 2rem;
		}

		:global(.dw-article h1) {
			padding-left: 4rem;
			padding-top: 0.65rem;
			padding-bottom: 0.65rem;
			margin-left: -1rem;
			margin-right: -1rem;
			padding-right: 1rem;
			font-size: 1.5rem;
			line-height: 2.5rem;
		}
	}

	.cs-bg-art {
		position: fixed;
		inset: 0;
		z-index: -1;
		pointer-events: none;
	}

	.cs-bg-art img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0.12;
	}
</style>
