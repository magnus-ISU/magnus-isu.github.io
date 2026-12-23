<script>
import { mount, tick, unmount, untrack } from 'svelte';
import { afterNavigate, replaceState } from '$app/navigation';
import { page } from '$app/state';
import DiceRing from '$lib/components/DiceRing.svelte';
import BattleBlock from '$lib/components/BattleBlock.svelte';
import DraggableCounter from '$lib/components/DraggableCounter.svelte';
import TextBox from '$lib/components/TextBox.svelte';
import { characterSheet } from '$lib/dw/characterSheet.svelte.js';
import { autoResolve, parseChoices, pickChoice } from '$lib/dw/choices.js';
import LevelUpModal from '$lib/components/LevelUpModal.svelte';
import { insertAfterMove, levelUpHeader } from '$lib/dw/levelUp.js';
import { applyHeaderDamage, applyHeaderLoad, damageRolls } from '$lib/dw/damage.js';
import {
	caretAtPoint,
	caretRows,
	createEditor,
	editorText,
	getCaret,
	rehighlight,
	setCaret,
	setText,
	textRows,
} from '$lib/dw/lineEditor.js';
import { diceHistory } from '$lib/dw/diceHistory.svelte.js';
import {
	extractBattleBlocks,
	parseDefinitions,
	replaceBattleBlock,
} from '$lib/dw/encounterParse.js';
import { formatHeading, parseHeading } from '$lib/dw/headings.js';
import { commitHp as commitHpFn } from '$lib/dw/hpCommit.js';
import { ARMOR_RE, COUNTER_KINDS, WEIGHT_RE, carriedLoad, counterRe, splitItems, toggleStored } from '$lib/dw/items.js';
import { allMonsters } from '$lib/dw/monsters.js';
import { collapseTooltips, renderMarkdown, splitMarkdownChunks } from '$lib/dw/renderMarkdown.js';
import { getSpellPage } from '$lib/dw/spellPages.js';
import { expandSpellSources } from '$lib/dw/spellSources.js';
import { userMonsters } from '$lib/dw/userMonsters.svelte.js';

const STAT_NAMES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
const cs = characterSheet;

// A real character sheet has a 4-line header (name, vitals, stats, image). A
// plain document — first line has no comma — has only a 2-line header (title,
// image). Everything that skips past the header must use this count.
function headerLineCount(text) {
	return (text.split('\n')[0] || '').includes(',') ? 4 : 2;
}

// An h2 heading line, parsed (see headings.js), or null for any other line.
function parseH2(line) {
	if (!line.startsWith('## ')) return null;
	const h = parseHeading(line);
	return h?.level === 2 ? h : null;
}

// Rewrite the `##` heading of the section called `sectionName` with `change`
// applied to its parsed form. Every other marker on the line (break mode,
// choice) is preserved. Returns the new document, or null if there is no such
// section.
function rewriteSectionHeading(text, sectionName, change) {
	const lines = text.split('\n');
	for (let i = headerLineCount(text); i < lines.length; i++) {
		const h = parseH2(lines[i]);
		if (!h || h.text !== sectionName) continue;
		lines[i] = formatHeading({ ...h, ...change });
		return lines.join('\n');
	}
	return null;
}

// --- Multi-character tabs ---
const activeTab = $derived(characterSheet.activeIndex);

function switchTab(i) {
	if (i === activeTab) return;
	characterSheet.switchTo(i);
	undoStack = undoStack.filter((item) => item.type === 'delete');
}

// The URL names the open character: ?name=gwenivere opens the first one called
// that (any capitalization), and opening one puts its name there. A query
// rather than a path, so the page stays one prerendered file.
// Characters sharing a name are told apart by "&n=2", "&n=3"… for the second
// and later ones; an n past the last of them is the first.
const nameSlug = (name) => name.trim().toLowerCase().replace(/\s+/g, '-');
let urlChecked = false;

// The tabs whose character's name is `slug`, in order.
const slotsNamed = (slug) =>
	Array.from({ length: characterSheet.slotCount }, (_, i) => i).filter(
		(i) => nameSlug(characterSheet.slotName(i)) === slug,
	);

$effect(() => {
	if (!urlChecked) {
		urlChecked = true;
		const params = new URL(window.location.href).searchParams;
		const want = params.get('name') && nameSlug(params.get('name'));
		const same = want ? slotsNamed(want) : [];
		const n = Math.max(1, Math.round(+params.get('n')) || 1);
		const at = same[n - 1] ?? same[0];
		if (at !== undefined) untrack(() => switchTab(at));
	}
	const name = characterSheet.slotName(activeTab);
	const url = new URL(window.location.href);
	if (name) {
		const slug = nameSlug(name);
		const n = slotsNamed(slug).indexOf(activeTab) + 1;
		url.searchParams.set('name', slug);
		if (n > 1) url.searchParams.set('n', String(n));
		else url.searchParams.delete('n');
	} else {
		url.searchParams.delete('name');
		url.searchParams.delete('n');
	}
	// The URL can only change once the router is up (on a fresh load, just
	// after this page first runs).
	if (routerReady && url.href !== window.location.href) untrack(() => replaceState(url, page.state));
});

let routerReady = $state(false);
afterNavigate(() => {
	routerReady = true;
});

// The page is prerendered without any characters (they live in this browser),
// so until it runs here, show nothing rather than an empty editor.
let mounted = $state(false);
$effect(() => {
	mounted = true;
});

// The tabs sit at the bottom, under the sheet: after switching, stay at the
// bottom, so the tabs don't jump as the sheet above changes length.
async function pickTab(i) {
	if (i === activeTab) return;
	switchTab(i);
	await tick();
	window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
}

function addCharacter() {
	characterSheet.addSlot();
	undoStack = undoStack.filter((item) => item.type === 'delete');
}

function tabName(i) {
	return characterSheet.slotName(i) || 'Untitled';
}

// --- Delete character confirmation ---
let pendingDeleteIdx = $state(null);
let lastDeleteConfirmed = 0;
let longPressTimer = null;

function requestDelete(i) {
	if (characterSheet.slotCount <= 1) return;
	if (Date.now() - lastDeleteConfirmed < 60_000) {
		doDelete(i);
	} else {
		pendingDeleteIdx = i;
	}
}

function confirmDelete() {
	lastDeleteConfirmed = Date.now();
	doDelete(pendingDeleteIdx);
	pendingDeleteIdx = null;
}

function cancelDelete() {
	pendingDeleteIdx = null;
}

// Like switching tabs: stay at the bottom, by the tabs, as the sheet changes.
async function doDelete(i) {
	const removed = characterSheet.deleteSlot(i);
	if (!removed) return;
	undoStack.push({ type: 'delete', removed });
	await tick();
	window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
}

// A tab: click switches to it; long press (or shift+click) asks to delete it,
// and the click that ends the long press does nothing else.
let tabLongPressed = false;
function onTabPointerDown(e, i) {
	clearTimeout(longPressTimer);
	tabLongPressed = false;
	longPressTimer = setTimeout(() => {
		tabLongPressed = true;
		requestDelete(i);
	}, 500);
}

function onTabClick(e, i) {
	if (tabLongPressed) {
		tabLongPressed = false;
		return;
	}
	if (e.shiftKey) requestDelete(i);
	else pickTab(i);
}

function onTabPointerUp() {
	clearTimeout(longPressTimer);
}

const showNewButton = $derived(
	// Show "New Character" when there's no empty trailing slot
	characterSheet.slotCount === 0 ||
		!characterSheet.isEmpty ||
		activeTab !== characterSheet.slotCount - 1,
);

const parsed = $derived.by(() => {
	const lines = cs.value.split('\n');
	const get = (i) => lines[i]?.trim() || '';

	// Line 0: "Name, Class Level"
	const line0 = get(0);
	const commaIdx = line0.indexOf(',');
	const name = commaIdx >= 0 ? line0.slice(0, commaIdx).trim() : line0;
	const classLevel = commaIdx >= 0 ? line0.slice(commaIdx + 1).trim() : '';
	const clMatch = classLevel.match(/^(.+?)\s+(\d+)$/);
	const clazz = clMatch ? clMatch[1] : classLevel;
	const level = clMatch ? clMatch[2] : '';

	// Line 1: "Base HP 15, Armor 0, Damage d6, Base Load 6, HP 6"
	const vitalsLine = get(1);
	const vParts = vitalsLine.split(',').map((s) => s.trim());
	let exp = null,
		baseHp = null,
		armor = null,
		damage = null,
		baseLoad = null,
		hp = null;
	for (const p of vParts) {
		let m;
		if ((m = p.match(/^EXP\s+(\d+)$/i))) {
			exp = +m[1];
			continue;
		}
		if ((m = p.match(/^Base\s*HP\s+(\d+)$/i))) {
			baseHp = +m[1];
			continue;
		}
		if ((m = p.match(/^Armor\s+(-?\d+)$/i))) {
			armor = +m[1];
			continue;
		}
		if ((m = p.match(/^Damage\s+(.+)$/i))) {
			damage = m[1];
			continue;
		}
		if ((m = p.match(/^Base\s*Load\s+(\d+)$/i))) {
			baseLoad = +m[1];
			continue;
		}
		if ((m = p.match(/^HP\s+(-?\d+)$/i))) {
			hp = +m[1];
		}
	}

	// Line 2: "STR 2, DEX 1, CON 1, INT 0, WIS 0, CHA -1"
	const statsRaw = get(2);
	const stats = {};
	if (statsRaw) {
		const labeled = [...statsRaw.matchAll(/([A-Za-z]+)\s*([+-]?\d+)/g)];
		if (labeled.length > 0) {
			for (const m of labeled) stats[m[1].toUpperCase()] = +m[2];
		} else {
			const nums = statsRaw
				.split(/[,\s]+/)
				.map(Number)
				.filter((n) => !Number.isNaN(n));
			for (let i = 0; i < Math.min(nums.length, STAT_NAMES.length); i++) {
				stats[STAT_NAMES[i]] = nums[i];
			}
		}
	}

	// For a real character sheet (first line "Name, Class Level") the header is 4
	// lines: name, vitals, stats, image. Without a comma it's a plain document, so
	// the header is just title + image and the body starts right after.
	const image = commaIdx >= 0 ? get(3) : get(1);

	const body = lines.slice(commaIdx >= 0 ? 4 : 2).join('\n');

	return { name, clazz, level, exp, baseHp, armor, damage, baseLoad, hp, stats, image, body };
});

// Computed max values from base + stat modifiers
const maxHp = $derived(parsed.baseHp !== null ? parsed.baseHp + 3 * (parsed.stats.CON ?? 0) : null);
const maxLoad = $derived(
	parsed.baseLoad !== null ? parsed.baseLoad + (parsed.stats.STR ?? 0) : null,
);

// Carried weight and worn armor, from the items in the body
const bodyStats = $derived(carriedLoad(parsed.body));
const carriedWeight = $derived(bodyStats.weight);
const wornArmor = $derived(bodyStats.armor);
const totalArmor = $derived((parsed.armor ?? 0) + wornArmor);

const placeholders = $derived.by(() => {
	if (!cs.value.trim()) {
		return [
			'Shift+click or long-press a class in the sidebar to get started, or open a class and click its name, or press right to type anything',
		];
	}
	const lines = cs.value.split('\n');
	// A plain document (first line has no comma) only has a title + image header.
	const hints = (lines[0] || '').includes(',')
		? [
				'Name, Class Level',
				'EXP 0, Base HP 15, Armor 0, Damage d6, Base Load 6, HP 18',
				'STR 2, DEX 1, CON 1, INT 0, WIS 0, CHA -1',
				'Character art image URL',
			]
		: ['Title', 'Character art image URL'];
	// Only the header lines have hints — don't pad to document length, or the
	// editor overlay would render and measure a line per document line.
	return hints.map((h, i) => (lines[i]?.trim() ? '' : h));
});

const charSheetDefault =
	'Name, Class 1\nEXP 0, Base HP 15, Armor 0, Damage d6, Base Load 6, HP 15\nSTR 2, DEX 1, CON 1, INT 0, WIS 0, CHA -1\n/games/dungeon-world/art/magic-items.jpg\n';

function fmtMod(n) {
	return n > 0 ? `+${n}` : `${n}`;
}

// --- Undo stack for programmatic edits (HP/EXP) and slot deletions ---
let undoStack = [];

function pushUndo() {
	undoStack.push({ type: 'edit', value: cs.value });
}

function undo() {
	if (!undoStack.length) return;
	const item = undoStack.pop();
	if (item.type === 'edit') {
		cs.value = item.value;
	} else if (item.type === 'delete') {
		characterSheet.restoreSlot(item.removed);
	}
}

// --- HP editing ---
function updateHpInText(newHp) {
	const lines = cs.value.split('\n');
	const parts = lines[1].split(',').map((s) => s.trim());
	const idx = parts.findIndex((p) => /^HP\s/i.test(p) && !/^Base/i.test(p));
	if (idx !== -1) {
		pushUndo();
		parts[idx] = `HP ${newHp}`;
		lines[1] = parts.join(', ');
		cs.value = lines.join('\n');
	}
}

function updateExpInText(newExp) {
	pushUndo();
	const lines = cs.value.split('\n');
	const parts = lines[1].split(',').map((s) => s.trim());
	const idx = parts.findIndex((p) => /^EXP\s/i.test(p));
	if (idx !== -1) {
		parts[idx] = `EXP ${newExp}`;
	} else {
		parts.unshift(`EXP ${newExp}`);
	}
	lines[1] = parts.join(', ');
	cs.value = lines.join('\n');
}

function commitExpRaw(raw) {
	const result = commitHpFn(raw, parsed.exp ?? 0, null, 0);
	if (result !== null) updateExpInText(Math.max(0, result));
}

let hpDcRef = $state();
let expDcRef = $state();

// --- Deleting a used-up item: click its crossed-out text ---
// A line can hold several items joined by " and "; only the clicked one goes,
// and the line goes with its last item.
function deleteSpentItem(el) {
	const src = el.closest('.copy-line')?.dataset.src;
	if (src === undefined) return;
	const lines = cs.value.split('\n');
	const idx = lines.indexOf(src);
	if (idx === -1) return;
	const trailingWs = src.match(/\s*$/)[0];
	const parts = splitItems(src.replace(/\s*$/, ''));
	pushUndo();
	if (parts.length === 1) lines.splice(idx, 1);
	else {
		parts.splice(+el.dataset.part, 1);
		lines[idx] = parts.join(' and ') + trailingWs;
	}
	cs.value = lines.join('\n');
}

// --- Counter click-to-toggle (uses / charges / ammo / rations) ---
const COUNTER_ICON_SEL = COUNTER_KINDS.map((k) => `.${k}-icon`).join(', ');

function handleConsumableClick(icon) {
	const kind = COUNTER_KINDS.find((k) => icon.classList.contains(`${k}-icon`));
	if (!kind) return;
	// Per-render counters reset in every chunk and in recursive renders
	// (blockquotes), so data-*-idx attributes aren't document-global. Derive
	// the index from DOM order of this kind's groups instead, which matches
	// the top-to-bottom text order toggleConsumable scans in.
	const myGroup = icon.closest('.consumable-group');
	const groups = [];
	for (const el of charBodyEl.querySelectorAll(`.${kind}-icon`)) {
		const g = el.closest('.consumable-group');
		if (!groups.includes(g)) groups.push(g);
	}
	const idx = groups.indexOf(myGroup);
	const isUsed = icon.dataset.state === 'used';
	toggleConsumable(kind, idx, isUsed ? +1 : -1);
}

function toggleConsumable(kind, idx, delta) {
	const lines = cs.value.split('\n');
	const re = counterRe(kind);
	let count = 0;
	for (let i = headerLineCount(cs.value); i < lines.length; i++) {
		const matches = [...lines[i].matchAll(re)];
		for (const m of matches) {
			if (count === idx) {
				pushUndo();
				const max = m[2] ? +m[2] : +m[1];
				const cur = Math.min(+m[1], max);
				const newCur = Math.max(0, Math.min(max, cur + delta));
				const suffix = m[3];
				const replacement = newCur === max ? `[${max} ${suffix}]` : `[${newCur}/${max} ${suffix}]`;
				const before = lines[i].slice(0, m.index);
				const after = lines[i].slice(m.index + m[0].length);
				lines[i] = before + replacement + after;
				cs.value = lines.join('\n');
				return;
			}
			count++;
		}
	}
}

// --- Storing an item: click its weight, or its armor to take only that off ---
const GEAR_ICON_SEL = '.weight-icon, .armor-icon';

// Returns false if the icon isn't of a line that can change (a move filled in
// from a class's page, say).
function toggleGear(icon) {
	const el = icon.closest('[data-ln]');
	if (!el) return false;
	const ctx = editCtx();
	const range = srcRange(el, ctx);
	if (!range) return false;
	const kind = icon.classList.contains('weight-icon') ? 'weight' : 'armor';
	// The icons of an element come in the order of its text's markers.
	let n = [...el.querySelectorAll(`.${kind}-icon`)].indexOf(icon);
	for (let i = range.i; i <= range.j; i++) {
		const found = [...ctx.stored[i].matchAll(kind === 'weight' ? WEIGHT_RE : ARMOR_RE)].length;
		if (n >= found) {
			n -= found;
			continue;
		}
		pushUndo();
		ctx.stored[i] = toggleStored(ctx.stored[i], kind, n);
		writeStored(ctx);
		return true;
	}
	return false;
}

function commitHpRaw(raw) {
	const result = commitHpFn(raw, parsed.hp ?? 0, maxHp, totalArmor);
	if (result !== null) updateHpInText(result);
}

const hpFillPct = $derived(
	maxHp ? Math.max(0, Math.min(100, ((parsed.hp ?? 0) / maxHp) * 100)) : 0,
);

// --- Editable Armor ---
let editingArmor = $state(false);
let armorInputEl = $state();

function startEditArmor() {
	editingArmor = true;
	tick().then(() => {
		armorInputEl?.select();
	});
}

function commitArmor(el) {
	editingArmor = false;
	const val = parseInt(el.value, 10);
	if (Number.isNaN(val)) return;
	const newBaseArmor = val - wornArmor;
	pushUndo();
	const lines = cs.value.split('\n');
	const parts = lines[1].split(',').map((s) => s.trim());
	const idx = parts.findIndex((p) => /^Armor\s/i.test(p));
	if (idx !== -1) parts[idx] = `Armor ${newBaseArmor}`;
	lines[1] = parts.join(', ');
	cs.value = lines.join('\n');
}

// --- Editable Load ---
let editingLoad = $state(false);
let loadInputEl = $state();

function startEditLoad() {
	editingLoad = true;
	tick().then(() => {
		loadInputEl?.select();
	});
}

function commitLoad(el) {
	editingLoad = false;
	const val = parseInt(el.value, 10);
	if (Number.isNaN(val)) return;
	const newBaseLoad = val - (parsed.stats.STR ?? 0);
	pushUndo();
	const lines = cs.value.split('\n');
	const parts = lines[1].split(',').map((s) => s.trim());
	const idx = parts.findIndex((p) => /^Base\s*Load\s/i.test(p));
	if (idx !== -1) parts[idx] = `Base Load ${newBaseLoad}`;
	lines[1] = parts.join(', ');
	cs.value = lines.join('\n');
}

function hpColor(current, max) {
	if (current == null || max == null) return '#5aaa6a';
	if (current <= 0) return '#e05555';
	const pct = current / max;
	if (pct > 0.5) return '#5aaa6a';
	if (pct > 0.25) return '#d4a847';
	return '#e05555';
}

// --- Load helpers ---
const loadFillPct = $derived(
	maxLoad ? Math.max(0, Math.min(100, (carriedWeight / maxLoad) * 100)) : 0,
);

function loadColor(carried, max) {
	if (max == null) return '#d4a847';
	return carried > max ? '#e05555' : '#d4a847';
}

// --- Dice rolling ---
let rollResult = $state(null);
let rollKey = $state(0);

function rollDie(sides) {
	return Math.ceil(Math.random() * sides);
}

function launchDir(originX, originY) {
	const cx = window.innerWidth / 2;
	const cy = window.innerHeight / 2;
	const dx = cx - (originX ?? cx);
	const dy = cy - (originY ?? cy);
	const base = Math.atan2(dy, dx);
	const angle = base + (Math.random() - 0.5) * 0.8;
	const dist = 120 + Math.random() * 60;
	return { lx: Math.cos(angle) * dist, ly: Math.sin(angle) * dist };
}

function rollStat(ab, mod, e) {
	const r1 = rollDie(6),
		r2 = rollDie(6);
	const total = r1 + r2 + mod;
	const { lx, ly } = launchDir(e?.clientX, e?.clientY);
	rollKey++;
	rollResult = { ab, mod, total, mx: e.clientX, my: e.clientY, lx, ly };
	const modStr = mod !== 0 ? (mod > 0 ? `+${mod}` : `${mod}`) : '';
	diceHistory.add({
		formula: `2d6${modStr} ${ab}`,
		breakdown: `${r1}+${r2}${modStr}`,
		total,
		tier: rollTier(total, false),
	});
}

function rollDamageFormula(formula, e) {
	const result = parseDamageFormula(formula);
	if (result === null) return;
	const { lx, ly } = launchDir(e?.clientX, e?.clientY);
	rollKey++;
	rollResult = {
		ab: 'DMG',
		mod: 0,
		total: result.total,
		mx: e.clientX,
		my: e.clientY,
		lx,
		ly,
		isDamage: true,
		formula,
	};
	diceHistory.add({
		formula,
		breakdown: result.rolls.join('+'),
		total: result.total,
		tier: 'damage',
	});
}

function parseDamageFormula(formula) {
	// Handles "d10", "2d6", "d10+d4", "d10+d4+d8", "2d4+3" etc.
	let total = 0;
	const rolls = [];
	let rest = formula.replace(/\s+/g, '');
	const parts = rest.match(/[+-]?[^+-]+/g);
	if (!parts) return null;
	let anyDice = false;
	for (const part of parts) {
		const dm = part.match(/^([+-]?)(\d+)?d(\d+)$/i);
		if (dm) {
			const sign = dm[1] === '-' ? -1 : 1;
			const count = +(dm[2] || 1);
			const sides = +dm[3];
			for (let i = 0; i < count; i++) {
				const v = rollDie(sides);
				total += sign * v;
				rolls.push(sign < 0 ? -v : v);
			}
			anyDice = true;
		} else {
			const n = parseInt(part, 10);
			if (!Number.isNaN(n)) {
				total += n;
				rolls.push(n);
			}
		}
	}
	return anyDice ? { total, rolls } : null;
}

function rollTier(total, isDamage) {
	if (isDamage) return 'damage';
	if (total >= 12) return 'crit';
	if (total >= 10) return 'strong';
	if (total >= 7) return 'weak';
	return 'miss';
}

// --- Stat drag-to-swap and drag-to-adjust ---
let dragStat = $state(null);
let dropTarget = $state(null);
let dragStartX = 0;
let dragStartY = 0;
let dragCurX = $state(0);
let dragCurY = $state(0);
let didStartDrag = false;
let statDragDelta = $state(0);
let statDragMode = $state(null); // 'swap' or 'adjust'

// How far down a stat must be dragged to count.
const STAT_ADJUST_DROP = 40;

// Dragging a stat, HP or EXP down out of the header shows the sheet's halves
// to drop it on: the left takes away, the right adds. { top, left, width,
// delta } while one is dragged.
let dropZones = $state(null);

function openDropZones(kind = null) {
	const sheet = document.querySelector('.cs-article')?.getBoundingClientRect();
	dropZones = {
		kind,
		top: sheetTopEl?.getBoundingClientRect().bottom ?? 0,
		left: sheet?.left ?? 0,
		width: sheet?.width ?? window.innerWidth,
		delta: 0,
	};
}

// The change a drag from startY to ev makes: which half it is over, below the
// header, times `size` (how much, from how far below where it counts it is).
function dropDelta(ev, startY, size = () => 1) {
	const z = dropZones;
	const from = Math.max(z?.top ?? 0, startY + STAT_ADJUST_DROP);
	if (!z || ev.clientY < from) return 0;
	const mid = z.left + z.width / 2;
	return (ev.clientX < mid ? -1 : 1) * size(ev.clientY - from);
}

// HP: one more for each 30px further down.
const hpDropDelta = (ev, start) => {
	if (!dropZones) openDropZones('hp');
	return dropDelta(ev, start.y, (down) => 1 + Math.floor(down / 30));
};
// EXP: one, until halfway down the screen; past it, one more for each 30px.
const expDropDelta = (ev, start) => {
	if (!dropZones) openDropZones();
	const past = ev.clientY - window.innerHeight / 2;
	return dropDelta(ev, start.y, () => (past < 0 ? 1 : 2 + Math.floor(past / 30)));
};
const showDropDelta = (d) => {
	if (d === null) dropZones = null;
	else if (dropZones) dropZones = { ...dropZones, delta: d };
};

// The armor's shield, as an item's "[2 Armor]" shows it.
const armorIcon = $derived(renderMarkdown(`[${totalArmor} Armor]`).replace(/^<p>|<\/p>$/g, ''));

// A drag is a change of HP, not damage: armor doesn't come off it.
function dragHp(delta) {
	const r = commitHpFn(`${delta > 0 ? '+' : '-'}${Math.abs(delta)}`, parsed.hp ?? 0, maxHp, 0);
	if (r !== null) updateHpInText(r);
}
function dragExp(delta) {
	updateExpInText(Math.max(0, (parsed.exp ?? 0) + delta));
}

let statLongTimer = null;
let statLongPressed = false;

// A click on a stat rolls it, with its debility; shift+click is a long press.
function onStatClick(e, ab, mod) {
	if (statLongPressed) {
		statLongPressed = false;
		return;
	}
	if (didStartDrag) return;
	if (e.shiftKey) toggleDebility(ab);
	else rollStat(ab, mod - (debilities[ab] ? 1 : 0), e);
}

function onStatPointerDown(e, ab) {
	dragStartX = e.clientX;
	dragStartY = e.clientY;
	didStartDrag = false;
	statDragDelta = 0;
	statDragMode = null;
	const startAb = ab;
	// Held still: give or take away the stat's debility (and don't roll).
	statLongPressed = false;
	clearTimeout(statLongTimer);
	statLongTimer = setTimeout(() => {
		statLongPressed = true;
		toggleDebility(startAb);
	}, 500);

	function onMove(ev) {
		const dx = ev.clientX - dragStartX;
		const dy = ev.clientY - dragStartY;
		if (!didStartDrag && Math.abs(dx) + Math.abs(dy) > 8) {
			clearTimeout(statLongTimer);
			didStartDrag = true;
			dragStat = startAb;
			// Lock to swap or adjust based on initial direction
			statDragMode = Math.abs(dx) > Math.abs(dy) ? 'swap' : 'adjust';
			if (statDragMode === 'adjust') openDropZones();
		}
		if (!didStartDrag) return;
		dragCurX = ev.clientX;
		dragCurY = ev.clientY;

		if (statDragMode === 'swap') {
			const el = document.elementFromPoint(ev.clientX, ev.clientY);
			const pill = el?.closest('.stat-pill');
			if (pill) {
				const target = pill.dataset.stat;
				dropTarget = target && target !== dragStat ? target : null;
			} else {
				dropTarget = null;
			}
		} else {
			// Down onto the sheet's left half takes one away, the right adds one.
			statDragDelta = dropDelta(ev, dragStartY);
			showDropDelta(statDragDelta);
		}
	}

	function onUp() {
		clearTimeout(statLongTimer);
		window.removeEventListener('pointermove', onMove);
		window.removeEventListener('pointerup', onUp);
		window.removeEventListener('pointercancel', onUp);
		if (didStartDrag) {
			if (statDragMode === 'swap' && dropTarget && dragStat) {
				swapStats(dragStat, dropTarget);
			} else if (statDragMode === 'adjust' && statDragDelta !== 0 && dragStat) {
				adjustStat(dragStat, statDragDelta);
			}
		}
		dragStat = null;
		dropTarget = null;
		didStartDrag = false;
		statDragDelta = 0;
		statDragMode = null;
		dropZones = null;
	}

	window.addEventListener('pointermove', onMove);
	window.addEventListener('pointerup', onUp);
	window.addEventListener('pointercancel', onUp);
}

function adjustStat(ab, delta) {
	pushUndo();
	const lines = cs.value.split('\n');
	const con = parsed.stats.CON ?? 0;
	lines[2] = rewriteStats(lines[2], (s) => (s.ab === ab ? { ...s, mod: s.mod + delta } : s));
	hpForCon(lines, con);
	cs.value = lines.join('\n');
}

// After a change to CON (lines[2]), max HP changes by 3 per point: a rise
// heals by as much, and a fall only brings HP down to the new max.
function hpForCon(lines, oldCon) {
	const con = Object.fromEntries(parseStatParts(lines[2]).map((s) => [s.ab, s.mod])).CON ?? 0;
	if (con === oldCon || parsed.baseHp === null || parsed.hp === null) return;
	const max = parsed.baseHp + 3 * con;
	const hp = con > oldCon ? parsed.hp + 3 * (con - oldCon) : Math.min(parsed.hp, max);
	const parts = lines[1].split(',').map((p) => p.trim());
	const idx = parts.findIndex((p) => /^HP\s/i.test(p) && !/^Base/i.test(p));
	if (idx === -1) return;
	parts[idx] = `HP ${hp}`;
	lines[1] = parts.join(', ');
}

// Swapping moves the values; a debility stays with its stat (Weak is STR's).
function swapStats(a, b) {
	pushUndo();
	const lines = cs.value.split('\n');
	const mods = Object.fromEntries(parseStatParts(lines[2]).map((s) => [s.ab, s.mod]));
	lines[2] = rewriteStats(lines[2], (s) =>
		s.ab === a ? { ...s, mod: mods[b] ?? 0 } : s.ab === b ? { ...s, mod: mods[a] ?? 0 } : s,
	);
	hpForCon(lines, mods.CON ?? 0);
	cs.value = lines.join('\n');
}

// --- Debilities ---
// Each stat's debility, written after its value: "STR 2 Weak, DEX 1, …". It
// takes 1 off the modifier for rolls (not for max HP or Load).
const DEBILITIES = { STR: 'Weak', DEX: 'Shaky', CON: 'Sick', INT: 'Stunned', WIS: 'Confused', CHA: 'Scarred' };

// "STR 2 Weak" → { ab: 'STR', mod: 2, debility: 'Weak' }, for each stat.
function parseStatParts(line) {
	return (line ?? '')
		.split(',')
		.map((p) => p.trim().match(/^([A-Za-z]+)\s*([+-]?\d+)(?:\s+([A-Za-z]+))?$/))
		.filter(Boolean)
		.map((m) => ({ ab: m[1].toUpperCase(), mod: +m[2], debility: m[3] ?? null }));
}

// The stats line with `change` applied to each stat, keeping every other part
// (and its name as written) as it was.
function rewriteStats(line, change) {
	return line
		.split(',')
		.map((p) => {
			const m = p.trim().match(/^([A-Za-z]+)\s*([+-]?\d+)(?:\s+([A-Za-z]+))?$/);
			if (!m) return p.trim();
			const s = change({ ab: m[1].toUpperCase(), mod: +m[2], debility: m[3] ?? null });
			return `${m[1]} ${s.mod}${s.debility ? ` ${s.debility}` : ''}`;
		})
		.join(', ');
}

function toggleDebility(ab) {
	if (headerLineCount(cs.value) !== 4) return;
	pushUndo();
	const lines = cs.value.split('\n');
	lines[2] = rewriteStats(lines[2], (s) =>
		s.ab === ab ? { ...s, debility: s.debility ? null : (DEBILITIES[ab] ?? 'Debilitated') } : s,
	);
	cs.value = lines.join('\n');
}

const debilities = $derived(
	Object.fromEntries(
		parseStatParts(cs.value.split('\n')[2])
			.filter((s) => s.debility)
			.map((s) => [s.ab, s.debility]),
	),
);

// Parse damage field into rollable entries (split on semicolons)
const damageEntries = $derived.by(() => {
	if (!parsed.damage) return [];
	// "+d4": the damage die plus d4 (see damage.js).
	return damageRolls(parsed.damage);
});

// The body renders as independent chunks (split at top-level headings and
// standalone map blocks) so a keystroke only re-renders — and only rebuilds
// the DOM of — the chunk it touched. Unchanged chunks hit the cache and keep
// their `{@html}` string identical, so Svelte leaves their DOM alone. This is
// what keeps typing responsive on large documents with many maps.
//
// Each rendered chunk gets a scope id, stamped on its choice options (see
// choices.js) so a click can be traced back to the chunk and from there to a
// line of the body. Identical chunks get distinct scopes (the key counts
// occurrences), otherwise a click in the second would edit the first.
// "## Spell Options :: Wizard Spells" sections are stored as just their
// heading and intro; the spells are filled in from the page to be shown.
const shownBody = $derived(
	expandSpellSources(parsed.body.split('\n'), getSpellPage).lines.join('\n'),
);
let chunkCache = new Map();
let chunkScopeSeq = 0;
let chunkStartLines = new Map(); // scope -> first line of the chunk in the body
const bodyChunks = $derived.by(() => {
	const chunks = splitMarkdownChunks(shownBody);
	const next = new Map();
	const starts = new Map();
	const seen = new Map();
	let line = 0;
	const out = chunks.map((c, n) => {
		const endsDoc = n === chunks.length - 1;
		const base = c.text;
		const nth = seen.get(base) || 0;
		seen.set(base, nth + 1);
		const key = `${nth}:${endsDoc ? 'end:' : ''}${base}`;
		let entry = chunkCache.get(key);
		if (entry === undefined) {
			const scope = `c${chunkScopeSeq++}`;
			entry = {
				scope,
				html: renderMarkdown(c.text, {
					battle: true,
					choiceScope: scope,
					lineTags: true,
					// Blank lines before a heading show as they do anywhere.
					blankLines: true,
					endsDoc,
				}),
			};
		}
		next.set(key, entry);
		starts.set(entry.scope, line);
		line += c.text.split('\n').length;
		return entry.html;
	});
	chunkCache = next;
	chunkStartLines = starts;
	return out;
});

// A click on a choice option: keep it, drop the markup and the options not
// taken. The option's group id is relative to its chunk; the chunk's scope
// gives the offset into the body.
function pickOption(el) {
	const start = chunkStartLines.get(el.dataset.cs);
	if (start === undefined) return;
	const [lineStr, nth] = el.dataset.cg.split(':');
	const id = nth === undefined ? `${+lineStr + start}` : `${+lineStr + start}:${nth}`;
	const opt = +el.dataset.co;
	// An advanced move ("(?[Level Up]…)") on a character sheet goes through the
	// level up modal, which picks it once everything else is chosen too.
	if (headerLineCount(cs.value) === 4 && parsed.level) {
		const shown = expandedBody();
		const g = parseChoices(shown.lines).groups.get(id);
		const o = g?.options[opt];
		if (o && g.kind !== 'inline' && /^level up$/i.test(g.choice.effect ?? '')) {
			// eslint-disable-next-line no-control-regex
			const lines = shown.lines.slice(o.start, o.end).join('\n').replace(/\x01/g, '\n').split('\n');
			while (lines.length && !lines.at(-1).trim()) lines.pop();
			levelUp = { id, opt, name: parseHeading(lines[0])?.text ?? '', lines, key: Date.now() };
			return;
		}
	}
	commitPick(id, opt);
}

// The body as shown, numbered like the renderer: multi-line tooltips are one
// line, and the spell options are filled in.
function expandedBody() {
	const hc = headerLineCount(cs.value);
	return expandSpellSources(
		collapseTooltips(cs.value.split('\n').slice(hc).join('\n')).split('\n'),
		getSpellPage,
	);
}

// Pick option `opt` of choice `id`, with `levelUp` (see levelUp.js) for a
// move taken through the level up modal: every change in one edit, one undo.
function commitPick(id, opt, levelUpChoice = null) {
	const hc = headerLineCount(cs.value);
	let header = cs.value.split('\n').slice(0, hc);
	const shown = expandedBody();
	const picked = pickChoice(shown.lines, id, opt, {
		setName: hc === 4 ? (name) => (header[0] = header[0].replace(/^[^,]*/, () => name)) : null,
		// "Name, Class 3" → "Name, Class 4", unless the modal does it.
		levelUp:
			hc === 4 && !levelUpChoice
				? () => (header[0] = header[0].replace(/(,.*\s)(\d+)\s*$/, (_, a, n) => a + (+n + 1)))
				: null,
	});
	if (!picked) return;
	// A pick can free a "*" choice that was inside it: that one takes itself.
	// What a move does to damage or Load ("(?damage+1)", "(?load+2)") changes the header.
	const effects = [];
	// Before compacting: a freed choice may take a move from the options read
	// from a page ("Take the mastery move **…**").
	let body = shown.compact(autoResolve(picked, effects));
	if (levelUpChoice) {
		// "noLevel": the move alone, no level, EXP or stat change.
		if (!levelUpChoice.noLevel) header = levelUpHeader(header, levelUpChoice);
		// A multiclass move's pick goes right after it, and may bring its own
		// "(?*>…)" lines (a spell list, say).
		if (levelUpChoice.extra) {
			body = autoResolve(insertAfterMove(body, levelUpChoice.moveName, levelUpChoice.extra), effects);
		}
	}
	if (hc === 4) header = applyHeaderLoad(applyHeaderDamage(header, effects), effects);
	pushUndo();
	// eslint-disable-next-line no-control-regex
	cs.value = [...header, ...body].join('\n').replace(/\x01/g, '\n');
}

// The advanced move being taken through the level up modal: { id, opt, name, lines }.
let levelUp = $state(null);

function acceptLevelUp(choice) {
	const lu = levelUp;
	levelUp = null;
	commitPick(lu.id, lu.opt, { ...choice, moveName: lu.name });
}
// --- Editing the sheet in place ---
// A double click on a line of the sheet (or beside it) edits that line's
// markdown where it is (see lineEditor.js). Arrows go on to the lines around
// it, Enter splits it, and the edit is saved on leaving the line. What the
// renderer tagged with its source line ("data-ln") can be edited; spells filled
// in from a spell page, counters, choices and statblocks can't.
const NO_LINE_EDIT = `${COUNTER_ICON_SEL}, ${GEAR_ICON_SEL}, .spent-item, .choice-opt, .battle-block, .dungeon-block, .code-block, a, .line-editor`;
let lineEdit = null; // { ed, el, range, kind }
let lineEditing = $state(false);

// The body as stored (tooltips on one line, as rendered), with the lines
// that filled-in spell sections add.
function editCtx() {
	const all = cs.value.split('\n');
	const hc = headerLineCount(cs.value);
	const stored = collapseTooltips(all.slice(hc).join('\n')).split('\n');
	const { generated } = expandSpellSources(stored, getSpellPage);
	return { all, hc, stored, generated };
}

function writeStored(ctx) {
	// eslint-disable-next-line no-control-regex
	cs.value = [...ctx.all.slice(0, ctx.hc), ...ctx.stored].join('\n').replace(/\x01/g, '\n');
}

// The stored lines an element shows, or null if they can't be edited.
function srcRange(el, ctx) {
	const start = chunkStartLines.get(el.dataset.cs);
	if (start === undefined || el.dataset.ln === undefined) return null;
	const a = start + +el.dataset.ln;
	const b = start + +(el.dataset.lnEnd ?? el.dataset.ln);
	let off = 0;
	for (const g of ctx.generated) {
		if (g >= a && g <= b) return null;
		if (g < a) off++;
	}
	const i = a - off;
	if (parseHeading(ctx.stored[i] ?? '')?.source) return null;
	return { i, j: b - off };
}

const lineCount = (text) => collapseTooltips(text).split('\n').length;
// eslint-disable-next-line no-control-regex
const rangeText = (ctx, r) => ctx.stored.slice(r.i, r.j + 1).join('\n').replace(/\x01/g, '\n');

function editableEls() {
	return [...charBodyEl.querySelectorAll('[data-ln]')].filter((el) => el.getClientRects().length);
}

function neighbour(ed, dir) {
	const els = editableEls();
	if (dir < 0) {
		const before = els.filter((el) => el.compareDocumentPosition(ed) & Node.DOCUMENT_POSITION_FOLLOWING);
		return before.at(-1) ?? null;
	}
	return els.find((el) => ed.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !ed.contains(el)) ?? null;
}

// Centre a floating editor in the gap where its mark is.
function placeInGap(ed, mark) {
	const box = mark.parentElement ?? charBodyEl;
	const r = box.getBoundingClientRect();
	const cs = getComputedStyle(box);
	ed.style.font = getComputedStyle(charBodyEl).font;
	ed.style.color = getComputedStyle(charBodyEl).color;
	// Where a paragraph there would start and end.
	const left = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
	const right = r.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
	const prev = neighbour(mark, -1)?.getBoundingClientRect();
	const next = neighbour(mark, 1)?.getBoundingClientRect();
	const h = ed.getBoundingClientRect().height;
	const top = prev ? prev.bottom : next ? next.top - h : r.top;
	const bottom = next && (!prev || next.top > prev.bottom) ? next.top : top + h;
	ed.style.top = `${(top + bottom) / 2 - h / 2 + window.scrollY}px`;
	ed.style.left = `${left + window.scrollX}px`;
	ed.style.width = `${right - left}px`;
}

// Where in an element's markdown a point on its rendered text is: the
// rendered text up to the point, found in order in the markdown (which has the
// same text, with markup around it).
function sourceOffsetAt(el, x, y) {
	let node, offset;
	if (document.caretPositionFromPoint) {
		const p = document.caretPositionFromPoint(x, y);
		node = p?.offsetNode;
		offset = p?.offset;
	} else if (document.caretRangeFromPoint) {
		const r = document.caretRangeFromPoint(x, y);
		node = r?.startContainer;
		offset = r?.startOffset;
	}
	const range = srcRange(el, editCtx());
	if (!range) return 'end';
	const raw = rangeText(editCtx(), range);
	if (!node || !el.contains(node)) return raw.length;
	// Past the end of the line's last row: the end of the source, after any
	// trailing markup such as `**` or `[3 uses]`.
	const all = document.createRange();
	all.selectNodeContents(el);
	const rects = [...all.getClientRects()].filter((r) => r.width > 0);
	const last = rects.at(-1);
	if (last && y >= last.top && x > last.right) return raw.length;
	const pre = document.createRange();
	pre.selectNodeContents(el);
	pre.setEnd(node, offset);
	const shown = pre.toString().replace(/\u200b/g, '');
	if (shown.length >= all.toString().replace(/\u200b/g, '').length) return raw.length;
	let j = 0;
	for (const ch of shown) {
		const at = raw.indexOf(ch, j);
		if (at === -1) continue;
		j = at + 1;
	}
	return j;
}

function kindOf(el) {
	if (el.tagName === 'TABLE') return 'table';
	if (el.tagName === 'LI') return 'li';
	if (/^H\d$/.test(el.tagName)) return 'heading';
	return 'line';
}

// The line at a point, or to the left of it: a double click beside a line
// edits it.
function lineAtPoint(target, x, y) {
	const box = target.closest('.move-block, .h2-section, .h2-group') ?? charBodyEl;
	let best = null;
	for (const el of editableEls()) {
		if (!box.contains(el)) continue;
		if ([...el.getClientRects()].some((r) => y >= r.top && y <= r.bottom && x >= r.left - 4)) best = el;
	}
	return best;
}

// What a point between two lines edits: the empty line there (a paragraph
// break), where the arrows would stop, as { idx }, its stored line; or with
// none (between list items, under a heading) the line above, as { el }. Null
// when the point isn't between two lines.
function gapAtPoint(target, x, y) {
	const box = target.closest('.move-block, .h2-section, .h2-group') ?? charBodyEl;
	const els = editableEls().filter((el) => box.contains(el));
	const ctx = editCtx();
	for (let k = 0; k + 1 < els.length; k++) {
		const a = els[k].getBoundingClientRect();
		const b = els[k + 1].getBoundingClientRect();
		if (!(y > a.bottom && y < b.top && x >= Math.min(a.left, b.left) - 4)) continue;
		const ra = srcRange(els[k], ctx);
		const rb = srcRange(els[k + 1], ctx);
		if (!ra) return null;
		if (rb) for (let i = ra.j + 1; i < rb.i; i++) if (!ctx.stored[i]?.trim()) return { idx: i };
		return { el: els[k] };
	}
	return null;
}

async function onBodyDblClick(e) {
	if (lineEdit) return;
	// The first click may have toggled an h3's glow, which renders it anew:
	// edit the heading as it is now, at the same place.
	if (pendingGlow) {
		pendingGlow();
		await tick();
	}
	let target = e.target;
	if (!target.isConnected) {
		await tick();
		target = document.elementFromPoint(e.clientX, e.clientY) ?? target;
	}
	if (!charBodyEl.contains(target) || target.closest(NO_LINE_EDIT)) return;
	let el = target.closest('[data-ln]');
	if (!el) el = lineAtPoint(target, e.clientX, e.clientY);
	if (!el) {
		const gap = gapAtPoint(target, e.clientX, e.clientY);
		if (!gap) return;
		diceRing?.dismiss();
		if (gap.el) openEditor(gap.el, 'end');
		else openAt({ idx: gap.idx, caret: 0 });
		return;
	}
	diceRing?.dismiss();
	openEditor(el, sourceOffsetAt(el, e.clientX, e.clientY));
}

// While editing, a press on another line of the sheet (or beside it) saves the
// edit and goes on editing there. A press anywhere else (the header, spells
// filled in from a spell page, counters…) ends the edit, as leaving it does.
function onBodyMouseDownEditing(e) {
	const le = lineEdit;
	if (!le || e.button !== 0 || le.ed.contains(e.target)) return;
	if (e.target.closest(NO_LINE_EDIT)) return;
	let el = e.target.closest('[data-ln]') ?? lineAtPoint(e.target, e.clientX, e.clientY);
	let r = el && srcRange(el, editCtx());
	// Between two lines: the empty line there, as the arrows would go, or the
	// line above.
	const gap = r ? null : gapAtPoint(e.target, e.clientX, e.clientY);
	// Under the line being edited (which isn't one of the sheet's lines while
	// it is): stay on it.
	if (
		gap?.el &&
		gap.el.compareDocumentPosition(le.ed) & Node.DOCUMENT_POSITION_FOLLOWING &&
		le.ed.getBoundingClientRect().bottom <= e.clientY
	) {
		e.preventDefault();
		return;
	}
	if (gap?.el) {
		el = gap.el;
		r = srcRange(el, editCtx());
	}
	const blank = gap?.idx ?? null;
	if (!r && (blank === null || (blank >= le.range.i && blank <= le.range.j))) return;
	// Keeps the focus in the editor, so leaving it doesn't end the edit first.
	e.preventDefault();
	const text = editorText(le.ed);
	const delta = lineCount(text) - (le.range.j - le.range.i + 1);
	const i = r ? r.i : blank;
	const caret = gap?.el ? 'end' : r ? sourceOffsetAt(el, e.clientX, e.clientY) : 0;
	commitEdit(le, text, { idx: i > le.range.j ? i + delta : i, caret });
}

// Open the editor on `el`, or (`phantom`) on a blank line, which shows as
// nothing: `phantom` is { range, place(ed) }. `caret`: 'start', 'end', an
// offset, a point { x, y }, or { x, edge: 'top' | 'bottom' } (from the line
// above or below).
function openEditor(el, caret, phantom = null) {
	const ctx = editCtx();
	const range = phantom ? phantom.range : srcRange(el, ctx);
	if (!range) return false;
	const kind = phantom ? 'line' : kindOf(el);
	const text = rangeText(ctx, range);
	// A heading keeps its look; anything else is a plain block, laid out by
	// layoutEditor as what its text would render as.
	// A quote keeps its look too (its bar, its colour).
	const quote = el?.tagName === 'BLOCKQUOTE';
	const ed = createEditor(kind === 'heading' || quote ? el.tagName.toLowerCase() : 'div', text);
	let mark = null;
	let hiddenBr = null;
	let renumbered = null;
	if (phantom) {
		// An empty line takes up no room on the sheet: a mark keeps its place
		// among the lines. A comment, which no layout or CSS (:last-child…)
		// sees, so nothing moves.
		mark = document.createComment('line-editor');
		phantom.place(mark);
		mark.after(ed);
	} else {
		// How far this line is from the one above, before the editor moves it.
		const lns = el.classList.contains('ln') ? [...(el.closest('p')?.querySelectorAll('.ln') ?? [])] : [];
		const above = lns[lns.indexOf(el) - 1];
		const step = above ? el.getBoundingClientRect().top - above.getBoundingClientRect().top : null;
		el.before(ed);
		// Spaced as what it stands in for (a list item's line height, a
		// heading's margins as the first in its block…), so nothing moves.
		const cs = getComputedStyle(el);
		for (const k of ['lineHeight', 'marginTop', 'marginBottom', 'paddingTop', 'paddingBottom']) ed.style[k] = cs[k];
		if (quote) {
			// Its text is in a paragraph of its own: that paragraph's spacing,
			// and each line's "> " out to the left, so the text stays put.
			const p = el.querySelector('p');
			if (p) {
				const ps = getComputedStyle(p);
				ed.style.lineHeight = ps.lineHeight;
				ed.style.paddingTop = `${parseFloat(cs.paddingTop) + parseFloat(ps.marginTop)}px`;
				ed.style.paddingBottom = `${parseFloat(cs.paddingBottom) + parseFloat(el.lastElementChild ? getComputedStyle(el.lastElementChild).marginBottom : ps.marginBottom)}px`;
			}
			const first = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT).nextNode();
			if (first?.textContent.startsWith('> ')) {
				const r = document.createRange();
				r.setStart(first, 0);
				r.setEnd(first, 2);
				ed.style.paddingLeft = `${parseFloat(cs.paddingLeft) - r.getBoundingClientRect().width}px`;
			}
		}
		// A numbered item: the one after it keeps its number, which the hidden
		// item would otherwise no longer count.
		const next = el.tagName === 'LI' && el.parentElement.tagName === 'OL' && el.nextElementSibling;
		if (next?.tagName === 'LI' && !next.hasAttribute('value')) {
			const items = [...el.parentElement.children].filter((x) => x.tagName === 'LI');
			next.value = el.parentElement.start + items.indexOf(next);
			renumbered = next;
		}
		// An empty line drawn at a paragraph's end, with an empty line above it
		// too: text typed on it starts a paragraph of its own, a paragraph's
		// space under the one above rather than a line. It goes there now (over
		// the empty line above), so typing doesn't move it.
		const para = el.closest('p');
		if (el.classList.contains('ln') && para && !el.textContent.replace(/​/g, '') && ctx.stored[range.i - 1]?.trim() === '') {
			const ps = getComputedStyle(para);
			// Measured, not taken from the styles: from the empty line above to
			// this one, less the paragraph's space.
			const up = (step ?? parseFloat(cs.lineHeight)) - parseFloat(ps.marginBottom) - parseFloat(ps.marginTop);
			if (up > 0) {
				ed.style.position = 'relative';
				ed.style.top = `-${up}px`;
			}
		}
		el.style.display = 'none';
		// A paragraph's line: its line break goes too, or the editor (a block
		// of its own) would leave an empty line under it.
		let br = el.nextSibling;
		while (br?.nodeType === Node.TEXT_NODE && !br.textContent.trim()) br = br.nextSibling;
		if (el.classList.contains('ln') && br?.nodeName === 'BR') {
			br.style.display = 'none';
			hiddenBr = br;
		}
	}
	lineEdit = { ed, el: phantom ? null : el, range, kind, mark, br: hiddenBr, renumbered };
	lineEditing = true;
	ed.addEventListener('keydown', onEditKey);
	ed.addEventListener('input', (e) => {
		if (e.isComposing) return;
		rehighlight(ed);
		layoutEditor(lineEdit);
	});
	ed.addEventListener('focusout', () => {
		if (lineEdit?.ed === ed && !lineEdit.moving) commitEdit(lineEdit, editorText(ed), null);
	});
	ed.focus({ preventScroll: true });
	layoutEditor(lineEdit);
	const len = text.length;
	if (caret === 'start') setCaret(ed, 0);
	else if (caret === 'end' || caret == null) setCaret(ed, len);
	else if (typeof caret === 'number') setCaret(ed, caret);
	else {
		const rows = textRows(ed);
		const y = caret.y ?? (caret.edge === 'top' ? rows.top : rows.bottom);
		if (!caretAtPoint(ed, caret.x, y)) setCaret(ed, caret.edge === 'top' ? 0 : len);
	}
	return true;
}

// Save the edit (the text replaces the lines it was opened on) and go on to
// `target`: { idx (a stored line, as it will be after saving), caret,
// insertBlank (add an empty line there first) }.
// `after` runs once the sheet shows the saved text; with `drop` the lines go
// altogether rather than becoming `text`.
async function commitEdit(le, text, target, range = le.range, after = null, drop = false) {
	lineEdit = null;
	le.ed.remove();
	le.mark?.remove();
	if (le.el) le.el.style.display = '';
	if (le.br) le.br.style.display = '';
	le.renumbered?.removeAttribute('value');
	const ctx = editCtx();
	const changed = drop || text !== rangeText(ctx, range) || target?.insertBlank;
	if (changed) {
		pushUndo();
		const repl = drop ? [] : [text, ...(target?.insertBlank ? [''] : [])];
		ctx.stored.splice(range.i, range.j - range.i + 1, ...repl);
		writeStored(ctx);
	}
	if (after) {
		await tick();
		after();
		if (!lineEdit) lineEditing = false;
		return;
	}
	if (!target) {
		lineEditing = false;
		return;
	}
	await tick();
	if (!openAt(target)) lineEditing = false;
}

function openAt({ idx, caret }) {
	const ctx = editCtx();
	const els = editableEls();
	const el = els.find((x) => srcRange(x, ctx)?.i === idx);
	if (el) return openEditor(el, caret);
	// A blank line: an editor of its own, after what comes before it.
	if (ctx.stored[idx] === undefined || ctx.stored[idx].trim()) return false;
	let anchor = null;
	for (const x of els) {
		const r = srcRange(x, ctx);
		if (r && r.j < idx) anchor = x;
	}
	return openEditor(null, caret, {
		range: { i: idx, j: idx },
		place(ed) {
			if (!anchor) return charBodyEl.prepend(ed);
			let block = anchor.closest('li, p, h1, h2, h3, h4, table') ?? anchor;
			if (block.tagName === 'LI') block = block.parentElement;
			const section = block.nextElementSibling;
			if (block.tagName === 'H2' && section?.classList.contains('h2-section')) section.prepend(ed);
			else block.after(ed);
		},
	});
}

const LIST_MARK = /^(\s*)([-*]|\d+\.)(\s+)/;
const ONLY_MARK = /^\s*(?:[-*]|\d+\.)\s*$/;

// Show the line being edited as what it would render as, on every change: an
// empty line floats in the gap it would leave (nothing moves), any other is
// in place, and one starting "- " is set in by a list's indent (or out by it,
// in a list, without).
function layoutEditor(le) {
	if (!le) return;
	const { ed, mark } = le;
	const text = editorText(ed);
	if (mark) {
		// Empty, it floats only in the gap between two paragraphs (the
		// paragraph break). Anywhere else it sits where its text would render,
		// so typing doesn't move it.
		const stored = editCtx().stored;
		const nextLine = stored[le.range.j + 1];
		const float = text === '' && !!nextLine?.trim() && !parseHeading(nextLine);
		if (float !== ed.classList.contains('line-editor-gap')) {
			const off = getCaret(ed) ?? text.length;
			le.moving = true;
			// Floating, it's outside the sheet altogether (over it, on the page).
			if (float) document.body.append(ed);
			else mark.after(ed);
			ed.classList.toggle('line-editor-gap', float);
			if (!float) for (const k of ['top', 'left', 'width', 'font', 'color']) ed.style[k] = '';
			ed.focus({ preventScroll: true });
			setCaret(ed, off);
			le.moving = false;
		}
		if (float) placeInGap(ed, mark);
		else {
			// Right under a paragraph's line it is one more line of that
			// paragraph: up against it, not a paragraph's space below.
			const prev = ed.previousElementSibling;
			const joins = prev?.tagName === 'P' && !!stored[le.range.i - 1]?.trim();
			let top = joins ? -parseFloat(getComputedStyle(prev).marginBottom) : 0;
			// After a paragraph ending in empty lines, from the one above this
			// line on: text here makes that one the paragraph break, and those
			// lines go, so it starts that much higher.
			if (!joins && prev?.tagName === 'P') {
				const ctx = editCtx();
				const lns = [...prev.querySelectorAll('.ln')];
				const going = lns.find((x) => (srcRange(x, ctx)?.i ?? -1) >= le.range.i - 1);
				// A line's span starts below its row (half the leading): the
				// first line's offset from the paragraph's top says how far.
				const lead = lns[0].getBoundingClientRect().top - prev.getBoundingClientRect().top;
				if (going) top = going.getBoundingClientRect().top - lead - prev.getBoundingClientRect().bottom;
			}
			ed.style.marginTop = top ? `${top}px` : '';
		}
	}
	if (le.kind === 'table' || le.kind === 'heading') return;
	const list = LIST_MARK.test(text);
	const inList = /^(?:UL|OL)$/.test(ed.parentElement?.tagName);
	const ul = charBodyEl.querySelector('ul, ol');
	const pad = (ul && getComputedStyle(ul).paddingLeft) || '1.5em';
	ed.style.marginLeft = list === inList ? '' : list ? pad : `-${pad}`;
	// The "- " or "1. " hangs out to the left, where the bullet was, so the
	// item's text stays where it was.
	ed.style.textIndent = '';
	const marker = list && text.match(LIST_MARK)[0];
	const first = marker && document.createTreeWalker(ed, NodeFilter.SHOW_TEXT).nextNode();
	if (first && first.length >= marker.length) {
		const r = document.createRange();
		r.setStart(first, 0);
		r.setEnd(first, marker.length);
		ed.style.textIndent = `-${r.getBoundingClientRect().width}px`;
	}
}

function onEditKey(e) {
	const le = lineEdit;
	if (!le || e.isComposing) return;
	const { ed, kind, range } = le;
	const text = editorText(ed);
	const off = getCaret(ed);
	const offEnd = getCaret(ed, true);
	const collapsed = off === offEnd;
	const plain = !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
	// Where a line after this one will be once the edit is saved.
	const delta = lineCount(text) - (range.j - range.i + 1);
	const shift = (r) => (r.i > range.j ? r.i + delta : r.i);
	const go = (el, caret) => {
		const r = el && srcRange(el, editCtx());
		if (!r) return;
		e.preventDefault();
		commitEdit(le, text, { idx: shift(r), caret });
	};

	if (e.key === 'Escape') {
		e.preventDefault();
		commitEdit(le, text, null);
		return;
	}
	// Shift+Enter is just Enter.
	if (e.key === 'Enter') {
		e.preventDefault();
		const before = text.slice(0, off);
		const rest = text.slice(offEnd);
		if (kind === 'table') {
			// At the end of a row, a new row after it; elsewhere a new line.
			const row = before.split('\n').at(-1) + rest.split('\n')[0];
			if (collapsed && (rest === '' || rest.startsWith('\n')) && row.trim().startsWith('|')) {
				const cols = Math.max(1, (row.match(/\|/g)?.length ?? 2) - 1);
				// Not between the header and its |---| line.
				const sep = rest.match(/^\n\|[ :|-]+\|[ \t]*(?=\n|$)/)?.[0] ?? '';
				const at = off + sep.length;
				setText(ed, `${text.slice(0, at)}\n|${'  |'.repeat(cols)}${text.slice(at)}`, at + 3);
			} else {
				setText(ed, `${before}\n${rest}`, off + 1);
			}
			return;
		}
		// A quote is edited whole: a new line in it, as a quote line.
		if (le.el?.tagName === 'BLOCKQUOTE') {
			setText(ed, `${before}\n> ${rest}`, off + 3);
			return;
		}
		const isList = kind !== 'heading' && LIST_MARK.test(text);
		const atEnd = collapsed && off === text.length;
		const rows = text.split('\n');
		// In a list, Enter on an empty item makes a new line in the item above
		// instead, and Enter on that (empty) line leaves the list.
		if (isList && atEnd && rows.length === 1 && ONLY_MARK.test(text)) {
			const ctx = editCtx();
			const prevEl = neighbour(le.mark ?? ed, -1);
			const pr = prevEl && srcRange(prevEl, ctx);
			const prevText = pr && rangeText(ctx, pr);
			if (pr && pr.j === range.i - 1 && LIST_MARK.test(prevText)) {
				const indent = ' '.repeat(prevText.match(LIST_MARK)[0].length);
				commitEdit(le, '', null, { i: range.i, j: range.j }, () => {
					// The item above, open with a new empty line of its own.
					const el = editableEls().find((x) => srcRange(x, editCtx())?.i === pr.i);
					if (!el || !openEditor(el, 'end')) return;
					const t = `${editorText(lineEdit.ed)}\n${indent}`;
					setText(lineEdit.ed, t, t.length);
				}, true);
				return;
			}
		}
		if (isList && atEnd && rows.length > 1 && !rows.at(-1).trim()) {
			const kept = rows.slice(0, -1).join('\n');
			commitEdit(le, `${kept}\n`, { idx: range.i + lineCount(kept), caret: 0 });
			return;
		}
		// A list item goes on as a new item.
		let prefix = '';
		const m = isList && text.match(LIST_MARK);
		if (m) prefix = m[1] + (/\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}.` : m[2]) + m[3];
		commitEdit(le, `${before}\n${prefix}${rest}`, {
			idx: range.i + lineCount(before),
			caret: prefix.length,
		});
		return;
	}
	if (e.key === 'Backspace' && collapsed && off === 0 && kind !== 'table') {
		const ctx = editCtx();
		const above = ctx.stored[range.i - 1];
		if (above === undefined) return;
		e.preventDefault();
		if (!above.trim()) {
			// The empty line above goes.
			commitEdit(le, text, { idx: range.i - 1, caret: 0 }, { i: range.i - 1, j: range.j });
			return;
		}
		const prevEl = neighbour(le.mark ?? ed, -1);
		const pr = prevEl && srcRange(prevEl, ctx);
		if (!pr || pr.j !== range.i - 1) return;
		const prevText = rangeText(ctx, pr);
		const own = kind === 'li' && LIST_MARK.test(prevText) ? text.replace(LIST_MARK, '') : text;
		commitEdit(le, prevText + own, { idx: pr.i, caret: prevText.length }, { i: pr.i, j: range.j });
		return;
	}
	if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && plain) {
		const rows = caretRows(ed);
		const up = e.key === 'ArrowUp';
		if (up ? !rows.atTop : !rows.atBottom) return;
		const next = neighbour(le.mark ?? ed, up ? -1 : 1);
		// Each empty line on the way (a paragraph break too) is stopped at, to
		// be typed on or removed.
		const ctx = editCtx();
		const beside = up ? range.i - 1 : range.j + 1;
		// The line after the sheet's last newline shows as nothing of its own
		// under an empty line (see endsDoc): Down from one stays put.
		if (!up && !text.trim() && beside === ctx.stored.length - 1 && !ctx.stored[beside].trim()) {
			e.preventDefault();
			return;
		}
		if (beside >= 0 && ctx.stored[beside] !== undefined && !ctx.stored[beside].trim()) {
			e.preventDefault();
			commitEdit(le, text, { idx: up ? beside : range.i + lineCount(text), caret: 0 });
			return;
		}
		// Down from a section's last line: a line to write on, the empty one
		// there or a new one. From an empty line, on to the heading.
		if (!up && (kind === 'line' || kind === 'li') && text.trim() && (!next || /^H\d$/.test(next.tagName))) {
			e.preventDefault();
			const after = editCtx().stored[range.j + 1];
			commitEdit(le, text, {
				idx: range.i + lineCount(text),
				caret: 0,
				insertBlank: !(after !== undefined && !after.trim()),
			});
			return;
		}
		if (next) go(next, { x: rows.x, edge: up ? 'bottom' : 'top' });
		else e.preventDefault();
		return;
	}
	// Left and Right, past either end, stop at an empty line there first, as
	// Up and Down do (and as in a plain textarea).
	const left = e.key === 'ArrowLeft' && plain && collapsed && off === 0;
	const right = e.key === 'ArrowRight' && plain && collapsed && off === text.length;
	if (left || right) {
		const beside = left ? range.i - 1 : range.j + 1;
		const line = editCtx().stored[beside];
		if (line !== undefined && !line.trim() && !(right && !text.trim() && beside === editCtx().stored.length - 1)) {
			e.preventDefault();
			commitEdit(le, text, { idx: left ? beside : range.i + lineCount(text), caret: 'end' });
			return;
		}
		go(neighbour(le.mark ?? ed, left ? -1 : 1), left ? 'end' : 'start');
	}
}

// A click on an h3 that isn't an option (a background once chosen, an advanced
// move once taken, a spell) marks it glowing ("### Name ###"), or unmarks it:
// a wizard's prepared spells, say. Fading out comes first, then the text.
function toggleH3Glow(el) {
	const start = chunkStartLines.get(el.dataset.cs);
	if (start === undefined) return;
	const hc = headerLineCount(cs.value);
	const all = cs.value.split('\n');
	// Same numbering as the shown body, then back past the filled-in spell
	// options to the line as stored.
	const stored = collapseTooltips(all.slice(hc).join('\n')).split('\n');
	const { generated } = expandSpellSources(stored, getSpellPage);
	const shownLine = start + +el.dataset.hl;
	if (generated.has(shownLine)) return;
	let i = shownLine;
	for (const g of generated) if (g < shownLine) i--;
	const h = parseHeading(stored[i] ?? '');
	if (h?.level !== 3) return;
	const commit = () => {
		pushUndo();
		stored[i] = formatHeading({ ...h, glow: !h.glow });
		// eslint-disable-next-line no-control-regex
		cs.value = [...all.slice(0, hc), ...stored].join('\n').replace(/\x01/g, '\n');
	};
	if (h.glow) {
		el.classList.remove('glow');
		const t = setTimeout(() => {
			pendingGlow = null;
			commit();
		}, 200);
		pendingGlow = () => {
			clearTimeout(t);
			pendingGlow = null;
			commit();
		};
	} else {
		commit();
	}
}
// An unglow waiting for its fade (a double click edits the text it leaves).
let pendingGlow = null;
const hasBody = $derived(bodyChunks.some((c) => c));

// The sticky header only makes sense for an actual character sheet, whose first
// line is "Name, Class Level". Without a comma the document is something else
// (e.g. an adventure), so skip the header entirely.
const hasHeaderRow = $derived((cs.value.split('\n')[0] || '').includes(','));

// ```battle blocks: parse the doc-local monster definitions and each block's
// encounter text, then mount interactive BattleBlock components into the
// placeholder divs rendered by renderMarkdown.
const battleBlocks = $derived(extractBattleBlocks(parsed.body));
const battleKnownMonsters = $derived.by(() => {
	const docDefs = battleBlocks.flatMap((b) => parseDefinitions(b.text));
	// Doc-local definitions take precedence (placed last so they win the name map).
	return [...allMonsters, ...userMonsters.list, ...docDefs];
});

function rewriteBattleBlock(index, newText) {
	cs.value = replaceBattleBlock(cs.value, index, newText);
}

const allSections = $derived(
	cs.value
		.split('\n')
		.slice(headerLineCount(cs.value))
		.map(parseH2)
		.filter(Boolean)
		.map((h) => ({ name: h.text, collapsed: h.collapsed })),
);

let charBodyEl = $state();
let sheetTopEl = $state();
let sheetTopHeight = $state(0);

// The phone layout (no left sidebar): the section buttons are part of the
// header there, so they stay with it; elsewhere they are beside the sheet.
let isPhone = $state(false);
$effect(() => {
	const mq = window.matchMedia('(max-width: 768px)');
	const update = () => (isPhone = mq.matches);
	update();
	mq.addEventListener('change', update);
	return () => mq.removeEventListener('change', update);
});

// On a phone the section buttons are one row of pills: touch scrolls it as
// it is; a mouse drags it, and the arrows page through it.
let sectionsEl = $state();
let sectionsDrag = null; // { x, left, moved }
let sectionsDragged = false;

function scrollSections(dir) {
	sectionsEl?.scrollBy({ left: dir * sectionsEl.clientWidth * 0.7, behavior: 'smooth' });
}

function onSectionsPointerDown(e) {
	sectionsDragged = false;
	if (e.pointerType !== 'mouse' || e.button !== 0) return;
	if (sectionsEl.scrollWidth <= sectionsEl.clientWidth) return;
	sectionsDrag = { x: e.clientX, left: sectionsEl.scrollLeft, moved: false };
}

function onSectionsPointerMove(e) {
	if (!sectionsDrag) return;
	// The button came up somewhere we didn't hear about (outside the window).
	if (!(e.buttons & 1)) {
		onSectionsPointerUp(e);
		return;
	}
	const dx = e.clientX - sectionsDrag.x;
	if (!sectionsDrag.moved && Math.abs(dx) < 5) return;
	if (!sectionsDrag.moved) {
		sectionsDrag.moved = true;
		// Keep hearing the pointer, and its release, wherever it goes.
		sectionsEl.setPointerCapture?.(e.pointerId);
	}
	sectionsEl.scrollLeft = sectionsDrag.left - dx;
}

function onSectionsPointerUp(e) {
	if (sectionsDrag?.moved) sectionsDragged = true;
	sectionsDrag = null;
	if (e?.pointerId !== undefined && sectionsEl?.hasPointerCapture?.(e.pointerId)) {
		sectionsEl.releasePointerCapture(e.pointerId);
	}
}

// The click that ends a drag doesn't press the pill it ends on.
function onSectionsClickCapture(e) {
	if (!sectionsDragged) return;
	sectionsDragged = false;
	e.stopPropagation();
	e.preventDefault();
}

// The text editor and character tabs live in a drawer below the sheet, closed
// until asked for, so the sheet itself is what you see first.
let editorOpen = $state(false);

// Open, the editor is all there is: the sheet goes, and the editor fills the
// screen under the button back and the character tabs. Closed again, the
// sheet comes back with you at its bottom, where the button was.
async function toggleEditor() {
	editorOpen = !editorOpen;
	await tick();
	window.scrollTo({ top: editorOpen ? 0 : document.documentElement.scrollHeight, behavior: 'instant' });
}

// The stat pills sit in the header row, between the character's name and the
// circles, whenever that gap is wide enough for them; otherwise they get a row
// of their own underneath. The gap is the same in both layouts, so measuring
// it cannot make the layout flip back and forth.
//
// Either way they would be centred where the sheet's section headings are —
// the middle of the body column. In the header row, where that spot is not
// clear of the name and the circles, they go as near it as they fit: pushed
// left by the circles, and only then right by the name. In their own row
// they are centred across the header. statsShift is how far that is from
// where the flex layout centres them.
let statsInline = $state(false);
let statsShift = $state(0);
let headerInfoEl = $state();
let headerCirclesEl = $state();
let statsEl = $state();

function placeStats() {
	if (!sheetTopEl || !headerInfoEl || !statsEl || window.innerWidth <= 768) {
		statsInline = false;
		statsShift = 0;
		return;
	}
	const pills = [...statsEl.querySelectorAll('.stat-pill')];
	const gap = parseFloat(getComputedStyle(statsEl).columnGap) || 0;
	const need =
		pills.reduce((w, pill) => w + pill.getBoundingClientRect().width, 0) +
		gap * Math.max(0, pills.length - 1);
	const left = headerInfoEl.getBoundingClientRect().right;
	const right = (headerCirclesEl ?? sheetTopEl).getBoundingClientRect()[
		headerCirclesEl ? 'left' : 'right'
	];
	// Leave some air on either side.
	statsInline = right - left >= need + 64;
	// In a row of their own they are simply centred in it.
	if (!statsInline) {
		statsShift = 0;
		return;
	}
	// The space the pills are centred in as things stand, and where they
	// would rather be.
	const [from, to] = [left, right];
	const air = 24;
	const column = (charBodyEl ?? sheetTopEl).getBoundingClientRect();
	const want = column.left + column.width / 2;
	// The nearest centre that keeps every pill clear: the right-hand limit
	// first, then the left, which wins if they cross.
	const lo = from + air + need / 2;
	const hi = to - air - need / 2;
	const centre = Math.max(lo, Math.min(hi, want));
	statsShift = Math.round(centre - (from + to) / 2);
}

$effect(() => {
	if (!sheetTopEl) return;
	const ro = new ResizeObserver(() => {
		sheetTopHeight = sheetTopEl.offsetHeight;
		placeStats();
	});
	ro.observe(sheetTopEl);
	return () => ro.disconnect();
});

// The header's contents changed (a longer name, another damage circle…).
$effect(() => {
	void parsed;
	void damageEntries;
	void charBodyEl;
	tick().then(placeStats);
});

// Mount BattleBlock components into the placeholder divs. Re-runs only on
// structural body changes (bodyChunks) or when blocks are added/removed
// (battleBlocks.length) — battle content edits are read untracked so HP/name
// ticks don't blow away and remount the statblocks.
$effect(() => {
	void bodyChunks;
	const blockCount = battleBlocks.length;
	if (!charBodyEl || blockCount === 0) return;
	const instances = untrack(() => {
		const blocks = battleBlocks;
		const known = battleKnownMonsters;
		const placeholders = charBodyEl.querySelectorAll('.battle-block');
		const mounted = [];
		placeholders.forEach((el, idx) => {
			const block = blocks[idx];
			if (!block) return;
			el.innerHTML = '';
			mounted.push(
				mount(BattleBlock, {
					target: el,
					props: {
						text: block.text,
						knownMonsters: known,
						blockIndex: idx,
						onEdit: rewriteBattleBlock,
					},
				}),
			);
		});
		return mounted;
	});
	return () => {
		for (const inst of instances) unmount(inst);
	};
});

// Dungeon map selection persistence. The selected room lives only in the DOM
// (toggled by the inline onclick), so a body re-render — e.g. collapsing a
// section, which rewrites cs.value — would reset it to the default room. We
// remember the selection per dungeon block (by document order) and re-apply it
// after each render.
let dungeonSelections = $state({});

function applyDungeonSelection(block, room) {
	block.querySelectorAll('.dungeon-room').forEach((e) => {
		e.classList.toggle('selected', e.dataset.room === room);
	});
	block.querySelectorAll('.dungeon-group').forEach((e) => {
		e.classList.toggle('selected', e.dataset.room === room);
	});
}

function captureDungeonSelection(block) {
	if (!charBodyEl) return;
	const blocks = [...charBodyEl.querySelectorAll('.dungeon-block')];
	const idx = blocks.indexOf(block);
	if (idx < 0) return;
	const sel = block.querySelector('.dungeon-room.selected');
	dungeonSelections = { ...dungeonSelections, [idx]: sel ? sel.dataset.room : null };
}

$effect(() => {
	void bodyChunks;
	if (!charBodyEl) return;
	untrack(() => {
		const blocks = charBodyEl.querySelectorAll('.dungeon-block');
		blocks.forEach((block, idx) => {
			const room = dungeonSelections[idx];
			if (room) applyDungeonSelection(block, room);
		});
	});
});

// Headings marked `### Name ###` in the text are shown glowing. The class is
// applied here rather than in the rendered HTML; re-rendered chunks lose it and
// untouched chunks keep it, so only headings without it need touching.
$effect(() => {
	void bodyChunks;
	if (!charBodyEl) return;
	for (const h3 of charBodyEl.querySelectorAll('h3[data-glow]:not(.glow)')) {
		h3.classList.add('glow');
	}
});

// --- Radial dice menu (see DiceRing.svelte) ---
// A glowing h3 toggles instead of opening the ring.
const DICE_SKIP =
	'button, input, textarea, a, select, .circle, .armor-display, .circle-draggable, .uses-icon, .rations-icon, .charges-icon, .ammo-icon, .char-body .weight-icon, .char-body .armor-icon, .choice-opt, .sheet-editor, .sheet-drawer, .char-tabs, .code-block, .char-name, .dungeon-map, .battle-block, .char-body h3[data-hl], .line-editor';
// Long pressing a heading copies its section: the heading and everything
// under it, up to the next heading as strong (see the layout's long press).
function setHeadingCopy(e) {
	const h = e.target.closest?.('.char-body :is(h1, h2, h3, h4, h5, h6)[data-ln]');
	if (!h) return;
	const ctx = editCtx();
	const r = srcRange(h, ctx);
	const level = r && parseHeading(ctx.stored[r.i] ?? '')?.level;
	if (!level) return;
	let end = r.i + 1;
	while (end < ctx.stored.length && !((parseHeading(ctx.stored[end]) ?? { level: 9 }).level <= level)) end++;
	// eslint-disable-next-line no-control-regex
	h.dataset.copy = ctx.stored.slice(r.i, end).join('\n').replace(/\x01/g, '\n').trimEnd();
}

// A click along the bottom of the sheet opens the text editor; anywhere else,
// the dice.
const EDITOR_STRIP = 42;
const inEditorStrip = (e) =>
	!editorOpen &&
	!!parsed.name &&
	e.clientY >= window.innerHeight - EDITOR_STRIP &&
	!e.target.closest?.('input, textarea, select, .line-editor');

// Ahead of every other click there (a counter, a choice…): caught on the
// way down.
function onStripClickCapture(e) {
	if (!inEditorStrip(e)) return;
	e.stopPropagation();
	e.preventDefault();
	diceRing?.dismiss();
	stripHint = null;
	toggleEditor();
}

function onArticleClick(e) {
	diceRing?.click(e, DICE_SKIP, DICE_DEFER);
}

// Over that strip, the drawer's arrow rises to where it is when scrolled all
// the way down (from where it is now, or from below the screen), to show what
// a click there does. Not when that is where it is already.
let stripHint = $state(null); // { x, from, to, up }
function updateStripHint(e) {
	const arrow = document.querySelector('.drawer-arrow');
	const toggle = arrow?.closest('.drawer-toggle');
	let want = !!e && !!toggle && inEditorStrip(e);
	if (want) {
		const r = arrow.getBoundingClientRect();
		const to = window.innerHeight - toggle.getBoundingClientRect().height / 2;
		const at = r.top + r.height / 2;
		if (at <= to + 1) want = false;
		else if (!stripHint?.up) {
			stripHint = { x: r.left + r.width / 2, from: Math.min(at, window.innerHeight + 12), to, up: false };
			requestAnimationFrame(() =>
				requestAnimationFrame(() => {
					if (stripHint) stripHint = { ...stripHint, up: true };
				}),
			);
		}
	}
	if (!want && stripHint?.up) {
		stripHint = { ...stripHint, up: false };
		setTimeout(() => {
			if (stripHint && !stripHint.up) stripHint = null;
		}, 200);
	}
}

// A click on text waits a moment: a double click edits it instead.
const DICE_DEFER = '.char-body [data-ln], .char-body p';
let diceRing = $state();

function expandAllAndScrollTo(sectionName) {
	const lines = cs.value.split('\n');
	for (let i = headerLineCount(cs.value); i < lines.length; i++) {
		const h = parseH2(lines[i]);
		if (h?.collapsed) lines[i] = formatHeading({ ...h, collapsed: false });
	}
	cs.value = lines.join('\n');
	tick().then(() => {
		if (!charBodyEl) return;
		for (const h2 of charBodyEl.querySelectorAll('h2')) {
			if (h2.textContent.trim() === sectionName) {
				const top = window.scrollY + h2.getBoundingClientRect().top - sheetTopHeight - 8;
				window.scrollTo({ top, behavior: 'smooth' });
				break;
			}
		}
	});
}

function collapseSection(sectionName) {
	if (!charBodyEl) return;
	for (const h2 of charBodyEl.querySelectorAll('h2')) {
		if (h2.textContent.trim() !== sectionName) continue;
		const group = h2.closest('.h2-group');
		function commitCollapse() {
			const next = rewriteSectionHeading(cs.value, sectionName, { collapsed: true });
			if (next !== null) cs.value = next;
		}
		if (group) {
			const fullH = group.scrollHeight;
			group.classList.add('collapsing');
			group.style.maxHeight = fullH + 'px';
			group.style.overflow = 'hidden';
			group.offsetHeight; // force reflow
			group.style.transition = 'max-height 0.3s ease';
			group.style.maxHeight = '0';
			group.addEventListener(
				'transitionend',
				() => {
					group.classList.remove('collapsing');
					group.style.maxHeight = '';
					group.style.overflow = '';
					group.style.transition = '';
					commitCollapse();
				},
				{ once: true },
			);
		} else {
			commitCollapse();
		}
		break;
	}
}

function scrollToSection(sectionName) {
	if (!charBodyEl) return;
	const allH2s = charBodyEl.querySelectorAll('h2');
	for (const h2 of allH2s) {
		if (h2.textContent.trim() === sectionName) {
			const top = window.scrollY + h2.getBoundingClientRect().top - sheetTopHeight - 8;
			window.scrollTo({ top, behavior: 'smooth' });
			break;
		}
	}
}

function expandSection(sectionName) {
	const next = rewriteSectionHeading(cs.value, sectionName, { collapsed: false });
	if (next !== null) cs.value = next;
	tick().then(() => {
		if (!charBodyEl) return;
		for (const newH2 of charBodyEl.querySelectorAll('h2')) {
			if (newH2.textContent.trim() !== sectionName) continue;
			const sib = newH2.nextElementSibling;
			// Compute and scroll to final position immediately (section is at full height after tick)
			const top = newH2.getBoundingClientRect().top + window.scrollY - sheetTopHeight - 8;
			window.scrollTo({ top, behavior: 'smooth' });
			if (sib?.classList.contains('h2-section')) {
				const fullH = sib.scrollHeight;
				sib.classList.remove('collapsed');
				sib.style.maxHeight = '0';
				sib.style.overflow = 'hidden';
				sib.offsetHeight;
				sib.style.transition = 'max-height 0.3s ease';
				sib.style.maxHeight = fullH + 'px';
				sib.addEventListener(
					'transitionend',
					() => {
						sib.style.maxHeight = '';
						sib.style.overflow = '';
						sib.style.transition = '';
					},
					{ once: true },
				);
			}
			break;
		}
	});
}
</script>

<svelte:window onkeydown={(e) => {
	if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey && undoStack.length && !e.target.closest?.('.line-editor')) {
		e.preventDefault();
		undo();
	}
}} />

<svelte:head>
	<title>Character Sheet - Dungeon World</title>
</svelte:head>

{#if levelUp}
	{#key levelUp.key}
		<LevelUpModal
			move={levelUp}
			level={+parsed.level}
			exp={parsed.exp}
			stats={parsed.stats}
			clazz={parsed.clazz}
			onaccept={acceptLevelUp}
			oncancel={() => (levelUp = null)}
		/>
	{/key}
{/if}

{#if pendingDeleteIdx !== null}
	<div class="modal-backdrop" onclick={cancelDelete} role="presentation">
		<div class="modal" onpointerdown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" tabindex="-1">
			<p>Delete <strong>{tabName(pendingDeleteIdx)}</strong>?</p>
			<div class="modal-actions">
				<button class="action-btn primary danger" onclick={confirmDelete}>Delete</button>
				<button class="action-btn" onclick={cancelDelete}>Cancel</button>
			</div>
		</div>
	</div>
{/if}

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article class="dw-article cs-article" class:editor-mode={editorOpen && !!parsed.name} onclick={onArticleClick} onclickcapture={onStripClickCapture} onpointerdown={(e) => {
	setHeadingCopy(e);
	diceRing?.pointerdown(e, lineEditing ? '*' : DICE_SKIP);
}} onmousemove={(e) => {
	diceRing?.move(e);
	updateStripHint(e);
}} onmouseleave={() => updateStripHint(null)}>
	{#if mounted && !parsed.name}
		<h1>Character Sheet</h1>
	{/if}

{#snippet editorDrawer()}
	<div class="char-tabs">
		{#each { length: characterSheet.slotCount } as _slot, i}
			<button
				class="char-tab"
				class:active={i === activeTab}
				class:conflict={!!characterSheet.slotConflict(i)}
				title={characterSheet.slotConflict(i)
					? `Kept from a sync ${characterSheet.slotConflict(i)}. Compare it with the other sheet of the same name, keep what you want, then delete one.`
					: undefined}
				onclick={(e) => onTabClick(e, i)}
				onpointerdown={(e) => onTabPointerDown(e, i)}
				onpointerup={onTabPointerUp}
				onpointercancel={onTabPointerUp}
			>{characterSheet.slotConflict(i) ? '⚠ ' : ''}{tabName(i)}</button>
		{/each}
		{#if showNewButton}
			<button class="char-tab char-tab-new" onclick={addCharacter}>+ New Character</button>
		{/if}
	</div>

	<div class="sheet-editor">
		<TextBox bind:value={cs.value} {placeholders} rows={12} onkeydown={(e) => {
			if (e.key === 'ArrowRight' && !cs.value.trim()) {
				e.preventDefault();
				cs.value = charSheetDefault;
			}
		}} />
	</div>
{/snippet}
			{#snippet sectionBar()}
			<!-- Beside the sheet, or on a phone a row of pills in the header:
			     scrolled by dragging or with the arrows. -->
			<div class="section-bar">
			<button class="bar-scroll" aria-label="Scroll sections left" onclick={() => scrollSections(-1)}>‹</button>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="collapsed-sidebar"
				bind:this={sectionsEl}
				onpointerdown={onSectionsPointerDown}
				onpointermove={onSectionsPointerMove}
				onpointerup={onSectionsPointerUp}
				onpointercancel={onSectionsPointerUp}
				onlostpointercapture={onSectionsPointerUp}
				onclickcapture={onSectionsClickCapture}
			>
				{#each allSections as section}
					<button
						class="sidebar-section-btn"
						class:sidebar-section-collapsed={section.collapsed}
						onclick={(e) => {
							// Shift+click is a long press.
							if (e.shiftKey) { section.collapsed ? expandAllAndScrollTo(section.name) : collapseSection(section.name); return; }
							const el = e.currentTarget;
							if (el._suppressClick) { el._suppressClick = false; return; }
							section.collapsed ? expandSection(section.name) : scrollToSection(section.name);
						}}
						onpointerdown={(e) => {
							const el = e.currentTarget;
							el._suppressClick = false;
							el._lpStart = { x: e.clientX, y: e.clientY };
							el._lpt = setTimeout(() => {
								el._suppressClick = true;
								section.collapsed ? expandAllAndScrollTo(section.name) : collapseSection(section.name);
							}, 500);
						}}
						onpointermove={(e) => {
							// A finger wobbles: only a real move (a swipe of the row) cancels.
							const s = e.currentTarget._lpStart;
							if (s && (e.clientX - s.x) ** 2 + (e.clientY - s.y) ** 2 > 100) clearTimeout(e.currentTarget._lpt);
						}}
						onpointerup={(e) => { clearTimeout(e.currentTarget._lpt); }}
						onpointercancel={(e) => { clearTimeout(e.currentTarget._lpt); }}
					>{section.name}</button>
				{/each}
			</div>
			<button class="bar-scroll" aria-label="Scroll sections right" onclick={() => scrollSections(1)}>›</button>
			</div>
			{/snippet}

	<!-- With no character yet, the editor is all there is to use. -->
	{#if mounted && !parsed.name}
		{@render editorDrawer()}
	{/if}

	{#if parsed.name}
		<div class="sheet-preview">
			{#if hasHeaderRow}
			<div class="sheet-top" class:stats-inline={statsInline} bind:this={sheetTopEl}>
			<div class="sheet-header">
				<div class="header-info" bind:this={headerInfoEl}>
					<h2 class="char-name" data-copy={cs.value} title="Long press to copy the whole sheet">{parsed.name}</h2>
					{#if parsed.clazz || parsed.level}
						<!-- "Level 1 Alchemist" -->
						<p class="char-subtitle">{[parsed.level && `Level ${parsed.level}`, parsed.clazz].filter(Boolean).join(' ')}</p>
					{/if}
				</div>
				{#if parsed.hp !== null || parsed.armor !== null || damageEntries.length > 0 || maxLoad !== null}
					<div class="header-circles" bind:this={headerCirclesEl}>
						{#if parsed.exp !== null}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div class="circle circle-xs circle-exp circle-draggable" onpointerdown={(e) => expDcRef?.handlePointerDown(e)}>
								<DraggableCounter bind:this={expDcRef} value={parsed.exp} oncommit={commitExpRaw} getDelta={expDropDelta} ondragchange={showDropDelta} ondragcommit={dragExp} inputWidth="1.5rem" class="circle-text" style="font-size: 0.7rem">
									{#snippet children()}{parsed.exp}{/snippet}
								</DraggableCounter>
								<span class="circle-label">EXP</span>
							</div>
						{/if}
						{#if maxLoad !== null}
							{@const ldC = loadColor(carriedWeight, maxLoad)}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div class="circle circle-sm" style="border-color: {ldC}; color: {ldC}" onclick={startEditLoad}>
								<div class="circle-fill" style="height: {loadFillPct}%; background: {ldC}"></div>
								{#if editingLoad}
									<input
										bind:this={loadInputEl}
										class="circle-input"
										type="number"
										value={maxLoad}
										onblur={(e) => commitLoad(e.target)}
										onkeydown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { editingLoad = false; } }}
									/>
								{:else}
									<span class="circle-text">{carriedWeight}/{maxLoad}</span>
								{/if}
								<span class="circle-label">Load</span>
							</div>
						{/if}
						{#if parsed.armor !== null}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div class="armor-display" onclick={startEditArmor}>
								<svg class="armor-shield" viewBox="0 0 512 549" xmlns="http://www.w3.org/2000/svg">
									<g transform="translate(0,37)">
										<path d="M256 16L48 96v160c0 138.5 89 229.3 208 240 119-10.7 208-101.5 208-240V96L256 16z" fill="#3a6faa" stroke="#2a4f7a" stroke-width="16"/>
										<path d="M256 48L80 116v140c0 120 78 199 176 210 98-11 176-90 176-210V116L256 48z" fill="#5a8fd4"/>
									</g>
									{#if !editingArmor}
										<text x="256" y="300" text-anchor="middle" dominant-baseline="central" font-size="240" font-weight="bold" fill="#fff" font-family="sans-serif">{totalArmor}</text>
									{/if}
								</svg>
								{#if editingArmor}
									<input
										bind:this={armorInputEl}
										class="armor-input"
										type="number"
										value={totalArmor}
										onblur={(e) => commitArmor(e.target)}
										onkeydown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { editingArmor = false; } }}
									/>
								{/if}
								<span class="armor-label">Armor</span>
							</div>
						{/if}
						{#if parsed.hp !== null && maxHp !== null}
							{@const hpC = hpColor(parsed.hp, maxHp)}
							<!-- svelte-ignore a11y_no_static_element_interactions -->
							<div class="circle circle-lg circle-draggable" style="border-color: {hpC}" onpointerdown={(e) => hpDcRef?.handlePointerDown(e)}>
								<div class="circle-fill" style="height: {hpFillPct}%; background: {hpC}"></div>
								<DraggableCounter bind:this={hpDcRef} value={parsed.hp} oncommit={commitHpRaw} getDelta={hpDropDelta} ondragchange={showDropDelta} ondragcommit={dragHp} inputWidth="2.5rem" class="circle-text" style="color: {hpC}">
									{#snippet children()}{parsed.hp}/{maxHp}{/snippet}
								</DraggableCounter>
								<span class="circle-label" style="color: {hpC}">Health</span>
							</div>
						{/if}
						{#each damageEntries as dmgEntry}
							<button class="circle circle-lg circle-damage" onclick={(e) => rollDamageFormula(dmgEntry, e)} title="Roll {dmgEntry}">
								<span class="circle-text">{dmgEntry}</span>
								<span class="circle-label">{'Damage'}</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>

			{#if Object.keys(parsed.stats).length > 0}
				<div class="char-stats" bind:this={statsEl} style:transform={statsShift ? `translateX(${statsShift}px)` : null}>
					{#each Object.entries(parsed.stats) as [ab, mod]}
						<!-- A debilitated stat counts one lower: shown in red, named below. -->
						<div class="stat-slot">
							<button
								class="stat-pill"
								class:drag-over={dropTarget === ab}
								class:dragging={dragStat === ab}
								class:debilitated={!!debilities[ab]}
								data-stat={ab}
								title={debilities[ab] ? `${debilities[ab]}: -1. Long press to remove` : 'Long press for a debility'}
								onclick={(e) => onStatClick(e, ab, mod)}
								onpointerdown={(e) => onStatPointerDown(e, ab)}
							>
								<span class="stat-label">{ab}</span>
								<span class="stat-value">{fmtMod(mod - (debilities[ab] ? 1 : 0))}</span>
							</button>
							{#if debilities[ab]}<span class="stat-debility">{debilities[ab]}</span>{/if}
						</div>
					{/each}
				</div>
			{/if}

			{#if isPhone}{@render sectionBar()}{/if}

			{#if dropZones}
				{@const d = dropZones.delta}
				{@const hp = dropZones.kind === 'hp'}
				<div
					class="stat-adjust-zones"
					aria-hidden="true"
					style="top: {dropZones.top}px; left: {dropZones.left}px; width: {dropZones.width}px"
				>
					<!-- HP always says how much; taking it away, how much damage
					     that is through armor. -->
					<div class="stat-adjust-zone minus" class:on={d < 0}>
						<span>−{d < -1 || (hp && d < 0) ? -d : hp ? 1 : ''}</span>
						{#if hp && d < 0 && totalArmor > 0}<span class="zone-note">{-d + totalArmor} damage {@html armorIcon}</span>{/if}
					</div>
					<div class="stat-adjust-zone plus" class:on={d > 0}>+{d > 1 || (hp && d > 0) ? d : hp ? 1 : ''}</div>
				</div>
			{/if}
			{#if dragStat && parsed.stats[dragStat] !== undefined}
				<div class="stat-drag-ghost" style="left: {dragCurX}px; top: {dragCurY}px">
					<span class="stat-label">{dragStat}</span>
					<span class="stat-value">{fmtMod(parsed.stats[dragStat] + (statDragMode === 'adjust' ? statDragDelta : 0))}</span>
				</div>
			{/if}
			</div>
			{/if}

			<div class="body-with-sidebar" style="--sheet-top-h: {sheetTopHeight}px">
			{#if hasBody}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="char-body" bind:this={charBodyEl} onmousedown={(e) => {
					if (e.target.closest(`${COUNTER_ICON_SEL}, ${GEAR_ICON_SEL}`)) e.preventDefault();
					onBodyMouseDownEditing(e);
				}} ondblclick={onBodyDblClick} onclick={(e) => {
					// Still editing: the click went on to another line (onBodyMouseDownEditing).
					if (lineEditing || e.target.closest('.line-editor')) return;
					// An unresolved choice: clicking anywhere on an option picks it,
					// ahead of whatever the option's content would do once it is yours.
					const option = e.target.closest('.choice-opt');
					if (option?.dataset.cs) {
						e.stopPropagation();
						pickOption(option);
						return;
					}
					const icon = e.target.closest(COUNTER_ICON_SEL);
					if (icon) {
						e.stopPropagation();
						handleConsumableClick(icon);
						return;
					}
					const spentItem = e.target.closest('.spent-item');
					if (spentItem) {
						e.stopPropagation();
						deleteSpentItem(spentItem);
						return;
					}
					const gear = e.target.closest(GEAR_ICON_SEL);
					if (gear && toggleGear(gear)) {
						e.stopPropagation();
						return;
					}
					const dBlock = e.target.closest('.dungeon-block');
					if (dBlock) {
						// The inline onclick has already toggled the selection in the DOM;
						// remember it so a body re-render (collapsing a section) can restore it.
						captureDungeonSelection(dBlock);
						return;
					}
					if (e.target.closest('.battle-block')) return;
					const glowH3 = e.target.closest('h3[data-hl]');
					// The second click of a double click edits instead (onBodyDblClick).
					if (glowH3 && e.detail < 2) {
						toggleH3Glow(glowH3);
						return;
					}
				}}>
					{#each bodyChunks as chunk}{@html chunk}{/each}
				</div>
			{/if}
			<!-- The raw text and the other characters, tucked away below the sheet:
			     inside this grid, so the sticky header and sidebar stay put beside it. -->
			<div class="sheet-drawer" class:open={editorOpen}>
				<button
					class="drawer-toggle"
					aria-expanded={editorOpen}
					title={editorOpen ? 'Hide the text editor' : 'Edit the text, or pick another character'}
					onclick={toggleEditor}
				>
					<svg class="drawer-arrow" class:hinted={!!stripHint} viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
				</button>
				{#if editorOpen}
					{@render editorDrawer()}
				{/if}
			</div>
			{#if !isPhone}{@render sectionBar()}{/if}
		</div>
	</div>
{/if}
</article>

<DiceRing bind:this={diceRing} />

{#if stripHint}
	<svg
		class="strip-hint"
		viewBox="0 0 24 24"
		aria-hidden="true"
		style="left: {stripHint.x}px; top: {stripHint.up ? stripHint.to : stripHint.from}px"
	><path d="M6 9l6 6 6-6" /></svg>
{/if}

<!-- Roll result -->
{#key rollKey}
	{#if rollResult}
		{@const tier = rollTier(rollResult.total, rollResult.isDamage)}
		<div
			class="roll-bubble roll-{tier}"
			class:roll-barb-white={rollResult.barbarian && rollResult.barbD6Higher}
			style="left: {rollResult.mx}px; top: {rollResult.my}px; --lx: {rollResult.lx}px; --ly: {rollResult.ly}px"
			onanimationend={() => { rollResult = null; }}
		>
			<span class="roll-total">{rollResult.barbarian ? rollResult.barbLabel : rollResult.total}</span>
			<span class="roll-label">
				{#if rollResult.isDamage}
					{rollResult.formula}
				{:else}
					2d6{rollResult.mod !== 0 ? fmtMod(rollResult.mod) : ''} {rollResult.ab}
				{/if}
			</span>
		</div>
	{/if}
{/key}

<style>
	/* A line being edited in place (see lineEditor.js): its markdown, plain. */
	:global(.line-editor) {
		white-space: pre-wrap;
		-webkit-user-select: text;
		user-select: text;
		cursor: text;
		caret-color: #d4a847;
		outline: none;
		position: relative;
	}

	/* Just a bar at its left, beside the text so nothing moves. */
	:global(.line-editor)::before {
		content: '';
		position: absolute;
		left: -0.5rem;
		top: 0;
		bottom: 0;
		width: 2px;
		background: #d4a847;
	}

	:global(.line-editor.line-editor-gap) {
		position: absolute;
		margin: 0;
		z-index: 5;
	}

	/* Lines are edited on a row of their own; a list item's "- " stands where
	   its bullet was. */
	:global(.char-body div.line-editor) {
		display: block;
		min-height: 1lh;
	}


	/* Item lines show a text cursor, ready to select; only their counters
	   (uses, charges, rations, ammo) show a pointer. */
	:global(.char-body .copy-line) {
		cursor: text;
	}
	:global(.char-body .consumable-group),
	:global(.char-body .consumable-group *) {
		cursor: pointer;
	}

	/* Monster statblocks (```battle blocks) shouldn't inherit the dice cursor. */
	:global(.char-body .battle-block) {
		cursor: default;
	}

	/* Reset layout's negative margins that assume 2.5rem parent padding */
	:global(.cs-article > h1) {
		margin-left: 0 !important;
		margin-right: 0 !important;
	}

	/* Full-width: remove parent padding, hide spacer and footer */
	:global(.dw-content:has(> .cs-article)) {
		padding-left: 0 !important;
		padding-right: 0 !important;
		padding-bottom: 0 !important;
		/* The sheet uses the whole screen: its header runs edge to edge, and
		   the editor and body centre themselves within it (--sheet-max). */
		max-width: none !important;
	}

	.cs-article {
		--sheet-max: 2000px;
	}

	/* With a character open, its header sits flush at the top of the page. */
	:global(.dw-content:has(> .cs-article .sheet-top)) {
		padding-top: 0;
	}

	:global(.dw-content:has(> .cs-article) .content-spacer) {
		display: none;
	}



	.char-tabs {
		display: flex;
		gap: 0.25rem;
		overflow-x: auto;
		-webkit-overflow-scrolling: touch;
		scrollbar-width: none;
		padding-bottom: 0.25rem;
		max-width: var(--sheet-max);
		margin: 0 auto 0.25rem;
		position: relative;
		z-index: 2;
	}

	.char-tabs::-webkit-scrollbar {
		display: none;
	}

	.char-tab {
		flex-shrink: 0;
		padding: 0.3rem 0.75rem;
		background: #2a2a2a;
		border: 1px solid #3a3a3a;
		border-radius: 4px 4px 0 0;
		color: #999;
		font: inherit;
		font-size: 0.8rem;
		cursor: pointer;
		white-space: nowrap;
		transition: background 0.15s, color 0.15s, border-color 0.15s;
		-webkit-user-select: none;
		user-select: none;
	}

	.char-tab:hover {
		background: #333;
		color: #ccc;
	}

	.char-tab.active {
		background: transparent;
		border-color: #555;
		border-bottom-color: transparent;
		color: #fff;
	}

	/* One half of a sync conflict: both copies were kept, and need merging. */
	.char-tab.conflict {
		border-color: #a04040;
		color: #e0a0a0;
	}

	.char-tab.conflict.active {
		border-bottom-color: transparent;
		color: #ffd0d0;
	}

	.char-tab-new {
		color: #666;
		border-style: dashed;
	}

	.char-tab-new:hover {
		color: #aabbff;
		border-color: #aabbff;
	}

	.sheet-editor, .char-tabs {
		cursor: auto;
	}

	.sheet-editor {
		max-width: var(--sheet-max);
		margin: -8px auto 1.5rem;
		border-radius: 6px;
	}
	.sheet-editor :global(textarea) {
		height: 60vh;
	}

	.sheet-drawer {
		grid-column: 2;
		grid-row: 2;
		min-width: 0;
		margin-top: 1rem;
		cursor: auto;
	}

	/* The editor open: only the drawer, one screen tall — the button back on
	   top, then the tabs, and the editor in all the rest. */
	.cs-article.editor-mode :is(.sheet-top, .char-body, .section-bar) {
		display: none;
	}

	.cs-article.editor-mode .body-with-sidebar {
		display: block;
	}

	:global(.dw-content:has(> .cs-article.editor-mode)) {
		padding-bottom: 0;
	}

	.cs-article.editor-mode .sheet-drawer {
		display: flex;
		flex-direction: column;
		height: 100vh;
		height: 100dvh;
		margin: 0;
	}

	.cs-article.editor-mode .drawer-toggle {
		flex: none;
		height: 3rem;
		border-top: none;
		border-bottom: 1px solid #2a2a2a;
	}

	.cs-article.editor-mode .char-tabs {
		flex: none;
		width: 100%;
		margin-top: 0.5rem;
	}

	.cs-article.editor-mode .sheet-editor {
		flex: 1;
		min-height: 0;
		width: 100%;
		margin: -8px auto 0.75rem;
		display: flex;
		flex-direction: column;
	}

	.cs-article.editor-mode .sheet-editor :global(.textbox-wrap) {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.cs-article.editor-mode .sheet-editor :global(textarea) {
		flex: 1;
		height: auto;
		min-height: 0;
		resize: none;
	}

	.drawer-toggle {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100px;
		background: none;
		border: none;
		border-top: 1px solid #2a2a2a;
		color: #555;
		cursor: pointer;
		transition: color 0.15s;
	}

	.drawer-toggle:hover,
	.drawer-toggle:focus-visible {
		color: #aaa;
	}

	.drawer-arrow {
		width: 24px;
		height: 24px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform 0.2s;
	}

	.drawer-arrow.hinted {
		visibility: hidden;
	}

	.strip-hint {
		position: fixed;
		z-index: 50;
		width: 24px;
		height: 24px;
		margin: -12px 0 0 -12px;
		pointer-events: none;
		fill: none;
		stroke: #aaa;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: top 0.2s ease-out;
	}

	.sheet-drawer.open .drawer-arrow {
		transform: rotate(180deg);
	}

	.sheet-top {
		position: sticky;
		top: 0;
		z-index: 9;
	}

	/* Room for the stats between the name and the circles: one row. */
	.sheet-top.stats-inline {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		background: #252525;
		border-bottom: 1px solid #333;
	}

	.sheet-top.stats-inline .sheet-header {
		display: contents;
	}

	.sheet-top.stats-inline .header-info {
		grid-area: 1 / 1;
		padding: 0.75rem 0 0.75rem 1rem;
	}

	.sheet-top.stats-inline .header-circles {
		grid-area: 1 / 3;
		padding: 0.75rem 1rem 0.75rem 0;
	}

	.sheet-top.stats-inline .char-stats {
		grid-area: 1 / 2;
		flex-wrap: nowrap;
		padding: 0;
		background: none;
		border-bottom: none;
		/* Its box overlaps the circles beside it: only the pills take clicks. */
		pointer-events: none;
	}

	.sheet-top.stats-inline .char-stats > * {
		pointer-events: auto;
	}

	/* --- Header with circles --- */
	.sheet-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.75rem 1rem;
		background: #252525;
		border-bottom: 1px solid #333;
	}

	.header-info {
		min-width: 0;
	}

	.char-name {
		margin: 0;
		font-size: 1.4rem;
		text-align: left;
		cursor: pointer;
		transition: color 0.2s;
	}
	.char-name:global(.copied) {
		color: #8f8;
	}

	.char-subtitle {
		margin: 0.2rem 0 0;
		font-size: 0.9rem;
		color: #aaa;
		font-style: italic;
	}

	.header-circles {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
	}

	/* --- Circles --- */
	.circle {
		position: relative;
		border-radius: 50%;
		border: 2px solid;
		background: #1a1a1a;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		font: inherit;
		padding: 0;
		cursor: default;
	}

	button.circle {
		cursor: pointer;
		transition: filter 0.15s;
	}

	.circle-draggable {
		cursor: ns-resize;
		touch-action: none;
	}

	button.circle:hover {
		filter: brightness(1.2);
	}

	.circle-lg {
		width: 60px;
		height: 60px;
	}

	.circle-md {
		width: 51px;
		height: 51px;
	}

	.circle-xs {
		width: 34px;
		height: 34px;
	}

	.circle-sm {
		width: 42px;
		height: 42px;
	}

	.circle-fill {
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		opacity: 0.25;
		transition: height 0.3s, background 0.3s;
	}

	.circle-text {
		position: relative;
		z-index: 1;
		font-weight: bold;
		font-size: 0.82rem;
		line-height: 1;
		cursor: pointer;
	}

	.circle-sm .circle-text {
		font-size: 0.75rem;
		cursor: default;
	}

	.circle-label {
		position: relative;
		z-index: 1;
		font-size: 0.5rem;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		opacity: 0.7;
		line-height: 1;
		margin-top: 2px;
	}

	.circle-damage {
		border-color: #e05555;
		color: #e05555;
	}

	.circle-exp {
		border-color: #9b59b6;
		color: #9b59b6;
	}

	/* --- Stat pills (centered, clickable) --- */
	/* Always one row: on a narrow screen the pills shrink rather than wrap. */
	.char-stats {
		display: flex;
		flex-wrap: nowrap;
		align-items: flex-start;
		justify-content: center;
		gap: clamp(0.2rem, 1.3vw, 0.5rem);
		padding: 0.75rem clamp(0.3rem, 2.5vw, 1rem);
		background: #1e1e1e;
		border-bottom: 1px solid #2c2c2c;
	}

	.stat-pill {
		display: flex;
		align-items: baseline;
		gap: 0.3rem;
		background: #2a2a2a;
		border: 1px solid #3a3a3a;
		border-radius: 999px;
		flex: 0 1 auto;
		min-width: 0;
		padding: 0.2rem calc(clamp(0.35rem, 1.7vw, 0.65rem) + 3px) 0.2rem clamp(0.35rem, 1.7vw, 0.65rem);
		font: inherit;
		/* Shrinks on a narrow screen, so six still fit on a row. */
		font-size: clamp(0.6rem, 2.75vw, 0.88rem);
		white-space: nowrap;
		color: #ddd;
		cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Crect x='2' y='2' width='20' height='20' rx='3' fill='%23222' stroke='%23aaa' stroke-width='1.5'/%3E%3Ccircle cx='7' cy='7' r='2' fill='%23fff'/%3E%3Ccircle cx='17' cy='7' r='2' fill='%23fff'/%3E%3Ccircle cx='7' cy='17' r='2' fill='%23fff'/%3E%3Ccircle cx='17' cy='17' r='2' fill='%23fff'/%3E%3Ccircle cx='12' cy='12' r='2' fill='%23fff'/%3E%3C/svg%3E") 12 12, pointer;
		transition: background 0.15s, border-color 0.15s;
		touch-action: none;
		-webkit-user-select: none;
		user-select: none;
	}

	/* While a stat is dragged down: the screen's halves, to drop it on. */
	.stat-adjust-zones {
		position: fixed;
		bottom: 0;
		z-index: 999;
		display: flex;
		pointer-events: none;
	}

	.stat-adjust-zone {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 6rem;
		font-weight: bold;
		opacity: 0.45;
		transition: opacity 0.12s, background 0.12s;
	}

	.stat-adjust-zone {
		flex-direction: column;
	}

	.zone-note {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 1.5rem;
		font-weight: normal;
	}

	.zone-note :global(.armor-icon) {
		width: 1.6em;
		height: 1.6em;
		transform: none !important;
	}

	/* White, glowing red or green. */
	.stat-adjust-zone.minus {
		background: rgba(224, 85, 85, 0.12);
		color: #fff;
		text-shadow: 0 0 6px #e05555, 0 2px 14px #e05555;
	}

	.stat-adjust-zone.plus {
		background: rgba(90, 170, 106, 0.12);
		color: #fff;
		text-shadow: 0 0 6px #5aaa6a, 0 2px 14px #5aaa6a;
	}

	.stat-adjust-zone :global(.armor-icon),
	.stat-adjust-zone :global(.armor-icon *) {
		text-shadow: none;
	}

	.stat-adjust-zone.on {
		opacity: 1;
	}

	.stat-adjust-zone.minus.on {
		background: rgba(224, 85, 85, 0.28);
	}

	.stat-adjust-zone.plus.on {
		background: rgba(90, 170, 106, 0.28);
	}

	.stat-pill.dragging {
		opacity: 0;
	}

	.stat-drag-ghost {
		position: fixed;
		transform: translate(-50%, -50%);
		display: flex;
		align-items: baseline;
		gap: 0.3rem;
		background: #2a2a2a;
		border: 1px solid #aabbff;
		border-radius: 999px;
		padding: 0.2rem 0.6rem;
		font-size: 0.88rem;
		white-space: nowrap;
		color: #ddd;
		pointer-events: none;
		z-index: 1000;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
	}

	.stat-pill:hover {
		background: #333;
		border-color: #555;
	}

	.stat-pill.drag-over {
		background: #3a3a5a;
		border-color: #aabbff;
		box-shadow: 0 0 8px #aabbff44;
	}

	/* A pill, and its debility's name under it if it has one. */
	.stat-slot {
		position: relative;
		display: flex;
		flex: 0 1 auto;
		min-width: 0;
	}

	.stat-pill.debilitated .stat-value {
		color: #e05555;
	}

	/* Hangs below the pill without taking room: nothing else moves. */
	.stat-debility {
		position: absolute;
		top: 100%;
		left: 50%;
		transform: translateX(-50%);
		margin-top: calc(0.1rem - 4px);
		pointer-events: none;
		font-size: clamp(0.58rem, 2.6vw, 0.7rem);
		font-style: italic;
		line-height: 1.1;
		color: #e05555;
		white-space: nowrap;
	}

	.stat-label {
		/* Relative to the pill, so it shrinks with it. */
		font-size: 0.82em;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: #888;
	}

	.stat-value {
		color: #ddd;
		font-weight: bold;
	}

	/* Every pill the same width, whatever its stat or number: fixed boxes for
	   each, in step with the pill's size. The names start and the numbers end
	   at the same place in every pill. */
	:is(.stat-pill, .stat-drag-ghost) :is(.stat-label, .stat-value) {
		flex: none;
	}

	:is(.stat-pill, .stat-drag-ghost) .stat-label {
		display: inline-block;
		width: 2.5em;
		text-align: left;
	}

	:is(.stat-pill, .stat-drag-ghost) .stat-value {
		display: inline-block;
		width: 1.25em;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	/* --- Body + sidebar layout --- */
	/* The body is centred on the screen at up to --sheet-max wide; the section
	   buttons stay at the right edge. On a narrow screen the side columns
	   shrink to nothing and to the buttons' width. */
	.body-with-sidebar {
		--sidebar-w: 100px;
		display: grid;
		grid-template-columns:
			minmax(0, 1fr) minmax(0, var(--sheet-max))
			minmax(var(--sidebar-w), 1fr);
		align-items: start;
	}

	/* --- Body --- */
	.char-body {
		grid-column: 2;
		grid-row: 1;
		min-width: 0;
		padding: 0.75rem 1.25rem;
		white-space: normal;
		word-wrap: break-word;
		/* For an editor floating over a paragraph break. */
		position: relative;
	}

	/* A paragraph's lines (wrapped, or one per newline) a little closer than
	   the rule pages'. */
	.char-body :global(p) {
		line-height: 1.55;
	}

	.collapsed-sidebar {
		grid-column: 3;
		grid-row: 1 / span 2;
		justify-self: end;
		box-sizing: border-box;
		width: var(--sidebar-w);
		flex-shrink: 0;
		padding: 1rem 0.3rem 8rem 0.2rem;
		overscroll-behavior: contain;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		align-self: flex-start;
		position: sticky;
		top: var(--sheet-top-h, 0px);
		height: calc(100vh - var(--sheet-top-h, 0px));
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: #444 transparent;
	}

	/* Beside the sheet, the bar is just its column of buttons. */
	.section-bar {
		display: contents;
	}

	.bar-scroll {
		display: none;
	}

	.sidebar-section-btn {
		flex-shrink: 0;
		user-select: none;
		-webkit-user-select: none;
		background: transparent;
		border: 1px solid rgba(255, 255, 255, 0.18);
		border-radius: 999px;
		color: #999;
		font-size: 0.68rem;
		font-family: inherit;
		padding: 0 0.5rem;
		min-height: 2.6rem;
		cursor: pointer;
		text-align: center;
		line-height: 2.6rem;
		transition: border-color 0.15s, color 0.15s;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		width: 100%;
		display: block;
	}

	.sidebar-section-btn:hover {
		border-color: rgba(255, 255, 255, 0.45);
		color: #ddd;
	}

	.sidebar-section-btn.sidebar-section-collapsed {
		opacity: 0.5;
		border-color: transparent;
		font-style: italic;
	}

	.char-body :global(p),
	.char-body :global(li) {
		width: fit-content;
		max-width: 100%;
		cursor: text;
	}
	/* A fit-content paragraph can't be centered by text-align alone. */
	.char-body :global([style*='text-align:center'] > p) {
		margin-inline: auto;
	}

	.char-body :global(td),
	.char-body :global(th),
	.char-body :global(blockquote) {
		cursor: text;
	}

	.char-body :global(h1) {
		position: static;
		background: transparent;
		border-bottom: none;
	}

	/* The space above an h2 is the one the class pages have (.dw-article h2). */
	/* An h2 is text like the rest: selectable, and the dice cursor (a click
	   opens the dice). */
	.char-body :global(h2) {
		cursor: inherit;
	}

	/* Except above the first section showing, which sits under the header.
	   Collapsed sections take up no room here, so they don't count. */
	.char-body > :global(:nth-child(1 of .h2-group:not(:has(> h2.collapsed-heading))) > h2) {
		margin-top: 0;
	}

	.char-body :global(.h2-group) {
		position: relative;
	}

	.char-body :global(.h2-group::before) {
		content: '';
		position: absolute;
		inset: 0 -0.5rem;
		border: 1px solid transparent;
		border-radius: 12px;
		pointer-events: none;
		transition: border-color 0.2s ease;
	}

	.char-body :global(.h2-group:has(> h2:hover)::before) {
		border-color: rgba(255, 255, 255, 0.2);
	}

	.char-body :global(.h2-group.collapsing::before) {
		transition: none;
		border-color: transparent;
	}

	.char-body :global(.h2-section.collapsed) {
		display: none;
		overflow: hidden;
	}

	.char-body :global(h2.collapsed-heading),
	.char-body :global(h2.collapsed-inline) {
		display: none;
	}

	/* A click on an h3 toggles its glow (or picks it, as an option), not the
	   dice: a pointer, not the dice cursor. */
	.char-body :global(h3) {
		margin-top: 0;
		cursor: pointer;
	}

	.char-body :global(h3.glow) {
		border-color: #d4a847;
		box-shadow: 0 0 12px #d4a847aa, inset 0 0 8px #d4a84733;
	}

	.char-body :global(.move-block + .move-block) {
		margin-top: 1rem;
	}

	.char-body :global(.h2-columns) {
		columns: 2;
		column-gap: 2rem;
	}

	@media (max-width: 1028px) {
		.char-body :global(.h2-columns) {
			columns: 1;
		}
	}

	.char-body :global(.move-block) { break-inside: avoid; }

	.char-body :global(.code-block) {
		background: #1a1a1a;
		border: 1px solid #333;
		border-radius: 4px;
		padding: 0.75rem 1rem;
		font-size: 0.85rem;
		white-space: pre-wrap;
		cursor: pointer;
		user-select: none;
		-webkit-user-select: none;

		transition: border-color 0.15s, color 0.15s;
	}

	.char-body :global(.code-block.copied) {
		border-color: #8f8;
		color: #8f8;
	}

	/* --- Roll bubble (launches from mouse) --- */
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

	.roll-strong {
		border-color: #5aaa6a;
		color: #5aaa6a;
	}

	.roll-weak {
		border-color: #d4a847;
		color: #d4a847;
	}

	.roll-miss {
		border-color: #e05555;
		color: #e05555;
	}

	.roll-crit {
		border-color: #c4f;
		color: #c4f;
	}

	.roll-damage {
		border-color: #333;
		color: #fff;
	}

	.roll-bubble.roll-barb-white {
		background: #ffffffee;
	}

	@media (max-width: 768px) {
		.sheet-top {
			top: 0;
		}

		.sheet-header {
			flex-wrap: wrap;
			padding: 0 1rem 0.4rem 4rem;
			gap: 0.25rem 0.5rem;
		}

		.header-info {
			display: flex;
			align-items: baseline;
			gap: 0.4rem;
			flex-wrap: nowrap;
			overflow: hidden;
			width: 100%;
			min-height: 2.5rem;
			padding-top: 0.4rem;
		}

		.char-name {
			font-size: 1rem;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
			flex-shrink: 1;
			min-width: 0;
		}

		.char-subtitle {
			margin: 0;
			margin-left: auto;
			font-size: 0.8rem;
			white-space: nowrap;
			flex-shrink: 0;
		}

		.header-circles {
			width: 100%;
			justify-content: center;
		}

		.circle-xs {
			width: 44px;
			height: 44px;
		}

		/* One column, with the sections as a row of pills on top, under the
		   header: one line at most, scrolled sideways. */
		.body-with-sidebar {
			grid-template-columns: minmax(0, 1fr);
		}

		.char-body {
			grid-column: 1;
			grid-row: 1;
		}

		.sheet-drawer {
			grid-column: 1;
			grid-row: 2;
		}

		/* In the header, under the stats: it scrolls with nothing but itself. */
		.section-bar {
			display: flex;
			align-items: center;
			gap: 0.2rem;
			padding: 0.3rem 0.25rem;
			background: rgba(30, 30, 30, 0.95);
			border-bottom: 1px solid #333;
		}

		.collapsed-sidebar {
			position: static;
			flex: 1;
			min-width: 0;
			width: auto;
			height: auto;
			padding: 0;
			flex-direction: row;
			gap: 0.3rem;
			overflow-x: auto;
			overflow-y: hidden;
			overscroll-behavior-x: contain;
			scrollbar-width: none;
			touch-action: pan-x;
		}

		.collapsed-sidebar::-webkit-scrollbar {
			display: none;
		}

		.sidebar-section-btn {
			width: auto;
			min-height: 0;
			line-height: 1.6rem;
			padding: 0 0.7rem;
			font-size: 0.8rem;
			background: #2a2a2a;
			border-color: #3a3a3a;
			color: #ddd;
			overflow: visible;
		}

		.sidebar-section-btn.sidebar-section-collapsed {
			border-color: #3a3a3a;
		}

		.bar-scroll {
			display: flex;
			align-items: center;
			justify-content: center;
			flex-shrink: 0;
			width: 1.8rem;
			height: 1.8rem;
			padding: 0;
			background: none;
			border: none;
			color: #888;
			font: inherit;
			font-size: 1.4rem;
			line-height: 1;
			cursor: pointer;
		}

		.bar-scroll:hover {
			color: #fff;
		}
	}

	/* Delete modal */
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.6);
		z-index: 2000;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.modal {
		background: #1e1e1e;
		border: 1px solid #444;
		border-radius: 8px;
		padding: 1.5rem 2rem;
		min-width: 260px;
		text-align: center;
	}

	.modal p {
		color: #ddd;
		margin: 0 0 1.25rem;
		font-size: 1rem;
	}

	.modal strong {
		color: #fff;
	}

	.modal-actions {
		display: flex;
		gap: 0.75rem;
		justify-content: center;
	}

	.action-btn {
		background: #252525;
		border: 1px solid #444;
		border-radius: 4px;
		color: #ccc;
		cursor: pointer;
		font-size: 0.85rem;
		padding: 0.45rem 1rem;
		font-family: inherit;
		transition: background 0.15s, color 0.15s, border-color 0.15s;
	}

	.action-btn:hover { background: #333; color: #fff; }

	.action-btn.primary {
		background: #d4a847;
		color: #1e1e1e;
		border-color: #d4a847;
		font-weight: bold;
	}

	.action-btn.primary:hover { background: #e0b850; }

	.action-btn.primary.danger {
		background: #c0392b;
		border-color: #c0392b;
	}

	.action-btn.primary.danger:hover { background: #d44438; }

	:global(.char-body .coin-icon) {
		display: inline-block;
		width: 24px;
		height: 24px;
		vertical-align: middle;
	}

	:global(.char-body .weight-icon) {
		display: inline-block;
		width: 22px;
		height: 22px;
		vertical-align: middle;
		color: #444;
		transform: translateY(-2px);
	}

	:global(.char-body .armor-icon) {
		display: inline-block;
		width: 22px;
		height: 22px;
		vertical-align: middle;
		transform: translateY(2px);
	}

	:global(.char-body .weight-icon),
	:global(.char-body .armor-icon) {
		cursor: pointer;
	}

	:global(.char-body .weight-icon:hover),
	:global(.char-body .armor-icon:hover) {
		filter: brightness(1.25);
	}

	:global(.char-body .consumable-group) {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		vertical-align: middle;
		-webkit-user-select: none;
		user-select: none;
	}

	:global(.char-body .uses-icon),
	:global(.char-body .charges-icon) {
		display: inline-block;
		width: 20px;
		height: 20px;
		vertical-align: middle;
		color: #ddd;
		transition: transform 0.1s;
		transform: translateY(-2px);
		overflow: visible;
		-webkit-user-select: none;
		user-select: none;
	}

	:global(.char-body .ammo-icon),
	:global(.char-body .rations-icon) {
		display: inline-block;
		width: 24px;
		height: 24px;
		vertical-align: middle;
		transition: transform 0.1s;
		transform: translateY(-3px);
		overflow: visible;
		margin: 0 -2px;
		-webkit-user-select: none;
		user-select: none;
	}

	:global(.char-body .uses-icon:hover),
	:global(.char-body .charges-icon:hover) {
		transform: translateY(-2px) scale(1.15);
	}

	:global(.char-body .ammo-icon:hover),
	:global(.char-body .rations-icon:hover) {
		transform: translateY(-3px) scale(1.15);
	}

	:global(.char-body .spent-item) {
		text-decoration: line-through;
		opacity: 0.55;
		cursor: pointer;
	}

	:global(.char-body .spent-item:hover:not(:has(.consumable-group:hover))) {
		text-decoration-color: #c33;
		opacity: 0.8;
	}

	.armor-display {
		display: flex;
		flex-direction: column;
		align-items: center;
		cursor: pointer;
		position: relative;
	}

	.armor-shield {
		width: 55px;
		height: 55px;
	}

	.armor-label {
		font-size: 0.5rem;
		font-weight: bold;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		opacity: 0.7;
		color: #5a8fd4;
		margin-top: 2px;
	}

	.armor-input {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -60%);
		width: 2rem;
		text-align: center;
		background: transparent;
		border: none;
		color: #fff;
		font-size: 0.9rem;
		font-weight: bold;
		font-family: inherit;
		outline: none;
	}

	.circle-input {
		width: 2.5rem;
		text-align: center;
		background: transparent;
		border: none;
		color: inherit;
		font-size: 0.75rem;
		font-weight: bold;
		font-family: inherit;
		outline: none;
		position: relative;
		z-index: 1;
	}

	/* Hide number input spinners */
	.armor-input::-webkit-inner-spin-button,
	.armor-input::-webkit-outer-spin-button,
	.circle-input::-webkit-inner-spin-button,
	.circle-input::-webkit-outer-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}
	.armor-input, .circle-input {
		-moz-appearance: textfield;
		appearance: textfield;
	}
</style>
