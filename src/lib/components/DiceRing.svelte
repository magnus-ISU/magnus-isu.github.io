<script>
// The ring of dice that a click opens (as on the character sheet), and the
// bubble its roll launches. The page calls click/pointerdown/move from its own
// handlers, passing what a click must not open the ring on as `skip`.
import { diceHistory } from '$lib/dw/diceHistory.svelte.js';

const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', '2d6', '1d6+1d8'];
const RADIUS = 70;
const MARGIN = 92; // radius + button radius
const EDGE_DEAD = 48; // clicks this close to a window edge never open it

let menu = $state(null); // { x, y, timer, closing }
let roll = $state(null);
let rollKey = $state(0);
let downPos = null;
let suppress = false;
let hadSelection = false; // a click that only ends a selection rolls nothing

const rollDie = (sides) => Math.ceil(Math.random() * sides);

function launchDir(x, y) {
	const cx = window.innerWidth / 2,
		cy = window.innerHeight / 2;
	const angle = Math.atan2(cy - y, cx - x) + (Math.random() - 0.5) * 0.8;
	const dist = 120 + Math.random() * 60;
	return { lx: Math.cos(angle) * dist, ly: Math.sin(angle) * dist };
}

function tier(total, isDamage) {
	if (isDamage) return 'damage';
	if (total >= 12) return 'crit';
	if (total >= 10) return 'strong';
	if (total >= 7) return 'weak';
	return 'miss';
}

function clickOk(x, y) {
	const w = window.innerWidth,
		h = window.innerHeight;
	return w >= 2 * MARGIN && h >= 2 * MARGIN && x >= EDGE_DEAD && y >= EDGE_DEAD && x <= w - EDGE_DEAD && y <= h - EDGE_DEAD;
}

function close() {
	if (!menu) return;
	if (menu.timer) clearTimeout(menu.timer);
	menu = { ...menu, closing: true, timer: null };
	setTimeout(() => (menu = null), 200);
}

export function move(e) {
	e.currentTarget?.classList?.toggle('radial-cursor', clickOk(e.clientX, e.clientY));
}

export function pointerdown(e, skip) {
	downPos = { x: e.clientX, y: e.clientY };
	hadSelection = !!String(window.getSelection?.() ?? '');
	if (e.target.closest('.radial-btn')) return;
	if (skip && e.target.closest(skip)) {
		suppress = true;
		if (menu && !menu.closing) close();
	}
}

// A click on what matches `defer` opens the ring a moment later, and a double
// click (which edits text on the sheet) closes it at once.
let pending = null;
const DOUBLE_CLICK_MS = 50;

// Close at once, with no animation.
export function dismiss() {
	clearTimeout(pending);
	pending = null;
	if (menu?.timer) clearTimeout(menu.timer);
	menu = null;
}

export function click(e, skip, defer) {
	if (e.detail >= 2) {
		dismiss();
		suppress = false;
		return;
	}
	if (suppress) {
		suppress = false;
		return;
	}
	if (downPos) {
		const dx = e.clientX - downPos.x,
			dy = e.clientY - downPos.y;
		if (dx * dx + dy * dy > 100) return;
	}
	if (skip && e.target.closest(skip)) return;
	if (hadSelection || String(window.getSelection?.() ?? '')) {
		hadSelection = false;
		return;
	}
	if (menu && !menu.closing) return close();
	if (!clickOk(e.clientX, e.clientY)) return;
	const x = Math.min(Math.max(e.clientX, MARGIN), window.innerWidth - MARGIN),
		y = Math.min(Math.max(e.clientY, MARGIN), window.innerHeight - MARGIN);
	const open = () => {
		pending = null;
		if (menu?.timer) clearTimeout(menu.timer);
		menu = { x, y, closing: false, timer: setTimeout(close, 5000) };
	};
	clearTimeout(pending);
	if (defer && e.target.closest(defer)) pending = setTimeout(open, DOUBLE_CLICK_MS);
	else open();
}

function rollFormula(formula, e) {
	if (menu?.timer) clearTimeout(menu.timer);
	menu = null;
	const isMove = formula === '2d6' || formula === '1d6+1d8';
	const rolls = formula.split('+').flatMap((part) => {
		const [n, sides] = part.split('d');
		return Array.from({ length: +(n || 1) }, () => rollDie(+sides));
	});
	const total = rolls.reduce((a, b) => a + b, 0);
	const barbarian = formula === '1d6+1d8';
	rollKey++;
	roll = {
		total,
		formula,
		isDamage: !isMove,
		mx: e.clientX,
		my: e.clientY,
		...launchDir(e.clientX, e.clientY),
		barbarian,
		barbLabel: rolls.join('+'),
		barbWhite: barbarian && rolls[0] > rolls[1],
	};
	diceHistory.add({ formula, breakdown: rolls.join('+'), total, tier: tier(total, !isMove) });
}
</script>

{#if menu}
	<div class="radial-menu" class:closing={menu.closing} style="left: {menu.x}px; top: {menu.y}px">
		{#each DICE as die, i}
			{@const angle = (i / DICE.length) * 2 * Math.PI - Math.PI / 2}
			<button
				class="radial-btn"
				style="transform: translate({Math.cos(angle) * RADIUS}px, {Math.sin(angle) * RADIUS}px)"
				onclick={(e) => { e.stopPropagation(); rollFormula(die, e); }}
			>{die}</button>
		{/each}
	</div>
{/if}

{#key rollKey}
	{#if roll}
		<div
			class="roll-bubble roll-{tier(roll.total, roll.isDamage)}"
			class:roll-barb-white={roll.barbWhite}
			style="left: {roll.mx}px; top: {roll.my}px; --lx: {roll.lx}px; --ly: {roll.ly}px"
			onanimationend={() => (roll = null)}
		>
			<span class="roll-total">{roll.barbarian ? roll.barbLabel : roll.total}</span>
			<span class="roll-label">{roll.formula}</span>
		</div>
	{/if}
{/key}

<style>
	:global(.radial-cursor) {
		cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Crect x='2' y='2' width='20' height='20' rx='3' fill='%23222' stroke='%23aaa' stroke-width='1.5'/%3E%3Ccircle cx='7' cy='7' r='2' fill='%23fff'/%3E%3Ccircle cx='17' cy='7' r='2' fill='%23fff'/%3E%3Ccircle cx='7' cy='17' r='2' fill='%23fff'/%3E%3Ccircle cx='17' cy='17' r='2' fill='%23fff'/%3E%3Ccircle cx='12' cy='12' r='2' fill='%23fff'/%3E%3C/svg%3E") 12 12, pointer;
	}

	.radial-menu {
		position: fixed;
		z-index: 100;
		pointer-events: none;
	}

	.radial-btn {
		position: absolute;
		pointer-events: auto;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 2px solid #d4a847;
		background: #1a1a1a;
		color: #d4a847;
		font: bold 0.65rem/1 inherit;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		margin-left: -22px;
		margin-top: -22px;
		transition: background 0.15s, color 0.15s;
		animation: radial-pop 0.2s ease-out both;
	}

	.closing .radial-btn {
		animation: radial-pop-out 0.2s ease-in both;
	}

	.radial-btn:hover {
		background: #d4a847;
		color: #1a1a1a;
	}

	@keyframes radial-pop {
		from { scale: 0; opacity: 0; }
		to   { scale: 1; opacity: 1; }
	}

	@keyframes radial-pop-out {
		from { scale: 1; opacity: 1; }
		to   { scale: 0; opacity: 0; }
	}

	@keyframes roll-launch {
		0%   { transform: translate(-50%, -50%) scale(0); opacity: 0; }
		15%  { transform: translate(calc(-50% + var(--lx) * 0.4), calc(-50% + var(--ly) * 0.4)) scale(1.15); opacity: 1; }
		30%  { transform: translate(calc(-50% + var(--lx) * 0.7), calc(-50% + var(--ly) * 0.7)) scale(1); opacity: 1; }
		75%  { transform: translate(calc(-50% + var(--lx)), calc(-50% + var(--ly))) scale(1); opacity: 1; }
		100% { transform: translate(calc(-50% + var(--lx) * 1.05), calc(-50% + var(--ly) * 1.05)) scale(0.9); opacity: 0; }
	}

	.roll-bubble {
		position: fixed;
		z-index: 200;
		pointer-events: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		padding: 1.5rem 2.5rem;
		border-radius: 16px;
		background: #1a1a1aee;
		border: 2px solid;
		animation: roll-launch 2s ease-out forwards;
		box-shadow: 0 0 40px #0008;
	}

	.roll-total {
		font-size: 3.5rem;
		font-weight: bold;
		line-height: 1;
	}

	.roll-label {
		font-size: 0.85rem;
		opacity: 0.7;
	}

	.roll-strong { border-color: #5aaa6a; color: #5aaa6a; }
	.roll-weak { border-color: #d4a847; color: #d4a847; }
	.roll-miss { border-color: #e05555; color: #e05555; }
	.roll-crit { border-color: #c4f; color: #c4f; }
	.roll-damage { border-color: #333; color: #fff; }
	.roll-bubble.roll-barb-white { background: #ffffffee; }
</style>
