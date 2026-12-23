// Item markers: what a thing weighs, and how much of it is left.
//
//   [1 Weight]  [2 Armor]  [+1 Armor]  [10 Coin]
//   [3 uses]  [5 rations]  [3 ammo]   stock: how much of the item is left. Its
//                                     weight shrinks with it, and once all is
//                                     gone the item is crossed out, to be
//                                     deleted or had back
//   [3 charges]                       a power the item holds: weight unchanged
//
// A counter that has been drawn on is written "[1/3 ammo]": one left of three.

import { parseChoices } from './choices.js';
import { collapseTooltips } from './tooltips.js';

// The items on a line, which " and " joins. An " and " within bold or italic
// text is part of an item's name: "**Poultices and Herbs**".
export function splitItems(line) {
	const parts = [];
	let start = 0,
		inEm = false;
	for (let i = 0; i < line.length; i++) {
		if (line[i] === '*') {
			while (line[i + 1] === '*') i++;
			inEm = !inEm;
		} else if (!inEm && line.startsWith(' and ', i)) {
			parts.push(line.slice(start, i));
			start = i + 5;
			i += 4;
		}
	}
	parts.push(line.slice(start));
	return parts;
}

const COUNTER_WORDS = { uses: 'uses?', charges: 'charges?', ammo: 'ammo', rations: 'rations?' };
export const COUNTER_KINDS = Object.keys(COUNTER_WORDS);

// Matches one kind of counter: [1] what is left (or the full count), [2] the
// full count if written, [3] the word as written.
export const counterRe = (kind) =>
	new RegExp(String.raw`\[(\d+)(?:\/(\d+))?\s+(${COUNTER_WORDS[kind]})\]`, 'gi');

const STOCK_RE = new RegExp(
	String.raw`\[(\d+)(?:\/(\d+))?\s+(?:${COUNTER_WORDS.uses}|${COUNTER_WORDS.rations}|${COUNTER_WORDS.ammo})\]`,
	'gi',
);
// "[40 Weight Stored]": it is the character's, but not on them (a piano at
// home, a cannon the horse pulls), so it counts for nothing toward Load.
export const WEIGHT_RE = /\[([^\]]+?) Weight( Stored)?\]/gi;

// The share of the item described by `text` that is left, by its stock
// counters (the fullest wins); null when it has none.
function stockLeft(text) {
	let share = null;
	for (const m of text.matchAll(STOCK_RE)) {
		const total = +(m[2] ?? m[1]);
		if (total > 0) share = Math.max(share ?? 0, Math.min(+m[1], total) / total);
	}
	return share;
}

// Whether the item described by `text` has stock, and all of it is gone.
export function isSpent(text) {
	return stockLeft(text) === 0;
}

// What an item weighs now: its weight scaled by the stock left, rounded up,
// so 1 of 5 rations still weighs 1. Charges leave it alone.
export function currentWeight(weight, text) {
	const share = stockLeft(text);
	return share === null ? weight : Math.ceil(weight * share);
}

// An item is written weight first — "[1 Weight] Bundle of Arrows [3 ammo]" —
// so the text a weight marker speaks for runs from the marker to the next one.
// `from` is the offset just past the marker.
export function weighedItem(line, from) {
	WEIGHT_RE.lastIndex = from;
	const next = WEIGHT_RE.exec(line);
	return line.slice(from, next ? next.index : line.length);
}

// The items on a line, as [start, end) spans: " and " joins them, and each
// weight after a part's first starts another ("[2 Weight] Bow, [1 Weight] …").
export function itemSpans(line) {
	const spans = [];
	let from = 0;
	for (const part of splitItems(line)) {
		let start = from;
		for (const w of [...part.matchAll(WEIGHT_RE)].slice(1)) {
			spans.push([start, from + w.index]);
			start = from + w.index;
		}
		spans.push([start, from + part.length]);
		from += part.length + 5;
	}
	return spans;
}

export const ARMOR_RE = /\[(\+?\d+) Armor( Stored)?\]/gi;

// Whether the armor at `at` is on a stored item ("[4 Weight Stored] [3 Armor]").
export function onStoredItem(line, at) {
	const [start, end] = itemSpans(line).find(([, b]) => at < b) ?? [0, 0];
	return [...line.slice(start, end).matchAll(WEIGHT_RE)].some((m) => m[2]);
}

// The line with the `n`th "weight" or "armor" marker (`kind`) on it stored, or
// had back if it was. A stored weight takes its item's armor along, but armor
// is stored alone: taken off and still carried. Armor clicked on a stored item
// is put on, so the item is had back with it.
export function toggleStored(line, kind, n) {
	const hit = [...line.matchAll(kind === 'weight' ? WEIGHT_RE : ARMOR_RE)][n];
	if (!hit) return line;
	const unstore = (tag) => tag.replace(/ Stored\]$/i, ']');
	const swap = (tag) => line.slice(0, hit.index) + tag + line.slice(hit.index + hit[0].length);
	if (kind === 'armor' && onStoredItem(line, hit.index)) {
		const [start, end] = itemSpans(line).find(([, b]) => hit.index < b);
		const worn = swap(unstore(hit[0]));
		const itemEnd = end + worn.length - line.length;
		return (
			worn.slice(0, start) +
			worn.slice(start, itemEnd).replace(WEIGHT_RE, unstore) +
			worn.slice(itemEnd)
		);
	}
	return swap(hit[2] ? unstore(hit[0]) : `${hit[0].slice(0, -1)} Stored]`);
}

// What a sheet's body adds up to: the weight carried and the armor worn.
// - Stock lightens an item as it goes; one used up weighs nothing.
// - Options of a choice nobody has made yet are not the character's.
// - A hundred coins weigh 1. "[2 Armor]" is armor worn, of which only the best
//   counts; "[+1 Armor]" adds to it.
export function carriedLoad(body) {
	const lines = collapseTooltips(body).split('\n');
	const offered = new Set(); // lines that are options
	const inlineSpans = new Map(); // line -> [start, end) spans of inline choices
	for (const g of parseChoices(lines).groups.values()) {
		if (g.kind === 'inline') {
			if (!inlineSpans.has(g.line)) inlineSpans.set(g.line, []);
			inlineSpans.get(g.line).push([g.start, g.end]);
		} else {
			for (const o of g.options) for (let j = o.start; j < o.end; j++) offered.add(j);
		}
	}

	let weight = 0;
	let coins = 0;
	let baseArmor = 0;
	let bonusArmor = 0;
	for (let i = 0; i < lines.length; i++) {
		if (offered.has(i)) continue;
		let line = lines[i];
		if (!line.includes('[')) continue;
		for (const [start, end] of (inlineSpans.get(i) ?? []).slice().reverse()) {
			line = line.slice(0, start) + line.slice(end);
		}
		// A stored item's armor isn't worn either. "[3 Armor Stored]" is armor
		// not worn alone.
		for (const m of line.matchAll(/\[([+-]?)(\d+)\s+(Weight|Armor|Coin)( Stored)?\]/gi)) {
			const val = (m[1] === '-' ? -1 : 1) * +m[2];
			const type = m[3].toLowerCase();
			if (type === 'armor' && (m[4] || onStoredItem(line, m.index))) continue;
			if (type === 'weight') {
				if (m[4]) continue;
				weight += currentWeight(val, weighedItem(line, m.index + m[0].length));
			} else if (type === 'coin') coins += val;
			else if (m[1]) bonusArmor += val;
			else baseArmor = Math.max(baseArmor, val);
		}
	}
	return { weight: weight + Math.floor(coins / 100), armor: baseArmor + bonusArmor };
}
