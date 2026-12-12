// Levelling up a character sheet (see the level up modal on the sheet page):
//   - spend Level+7 EXP (or not) and gain a level
//   - at an even level, +1 to a stat: capped at +2 at level 2, +3 after; CON
//     also heals 3 (its max HP rises with it), STR's Load rises by itself
//   - take an advanced move, and with a multiclass move, one from another class
import { parseChoices } from './choices.js';
import { parseHeading } from './headings.js';

export const STATS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];

// What levelling up to `level` costs: Level+7, the level being left.
export const expCost = (level) => level - 1 + 7;

// Whether reaching `level` raises a stat, and how high a stat can go then.
export const raisesStat = (level) => level % 2 === 0;
export const statCap = (level) => (level <= 2 ? 2 : 3);

// The header (the sheet's first 4 lines), levelled up: "Name, Class 3" goes to
// `toLevel` (4 unless given), `spendExp` takes what that costs off EXP, and
// `stat` (if any) goes up by 1.
export function levelUpHeader(header, { spendExp, stat, toLevel }) {
	const out = header.slice();
	const m = out[0].match(/^(.*,.*\s)(\d+)\s*$/);
	if (!m) return out;
	const to = toLevel ?? +m[2] + 1;
	out[0] = `${m[1]}${to}`;
	const vitals = out[1].split(',').map((s) => s.trim());
	const edit = (re, f) => {
		const i = vitals.findIndex((p) => re.test(p));
		if (i !== -1) vitals[i] = vitals[i].replace(/-?\d+$/, (n) => String(f(+n)));
	};
	if (spendExp) edit(/^EXP\s+\d+$/i, (n) => Math.max(0, n - expCost(to)));
	if (stat === 'CON') edit(/^HP\s+-?\d+$/i, (n) => n + 3);
	out[1] = vitals.join(', ');
	if (stat) {
		out[2] = out[2].replace(new RegExp(`\\b(${stat}\\s*)([+-]?\\d+)`, 'i'), (_, a, n) => {
			const v = +n + 1;
			return a + (/\+/.test(n) && v >= 0 ? `+${v}` : v);
		});
	}
	return out;
}

const NUMBERS = { one: 1, two: 2, three: 3 };

// A multiclass move ("Get one move from another class. Treat your level as 2
// lower.", "Take a non-multiclass move from the fighter, bard or thief class
// list."): which classes it draws from (null for any other) and how many
// levels lower. `classNames` are the classes there are, e.g. "Fighter".
// Not a multiclass move: null.
export function parseMulticlass(text, classNames) {
	const flat = text.replace(/\s+/g, ' ');
	const m = flat.match(
		/\b(?:get|take|choose|gain)\s+(?:one\s+(?:more\s+)?|a\s+|another\s+)?(?:non-multiclass\s+)?move\s+from\s+([^.]*)/i,
	);
	if (!m) return null;
	const lowerM = flat.match(/level as (\w+) lower/i);
	const lower = lowerM ? (NUMBERS[lowerM[1].toLowerCase()] ?? (+lowerM[1] || 0)) : 0;
	// "another class", "a class no one else is currently using": any but yours.
	if (/^(?:another|a) class/i.test(m[1])) return { classes: null, lower };
	const named = m[1]
		.replace(/\bclass(?:es)?\b|\blist\b/gi, '')
		.split(/,|\bor\b|\band\b/i)
		.map((s) => s.replace(/^\s*the\s+/i, '').trim().toLowerCase())
		.filter(Boolean);
	const classes = classNames.filter((c) => named.includes(c.toLowerCase()));
	return classes.length ? { classes, lower } : null;
}

const TIERS = { 'starting moves': 'starting', 'advanced moves': 'advanced', 'mastery moves': 'mastery' };

// A class page's moves: { name, tier, lines } for each h3 under its Starting,
// Advanced and Mastery Moves.
export function classMoves(raw) {
	const lines = raw.split('\n');
	const moves = [];
	let tier = null;
	let cur = null;
	const end = () => {
		if (!cur) return;
		while (cur.lines.length && !cur.lines.at(-1).trim()) cur.lines.pop();
		moves.push(cur);
		cur = null;
	};
	for (const line of lines) {
		const h = parseHeading(line);
		if (h && h.level <= 2) {
			end();
			tier = h.level === 2 ? (TIERS[h.text.trim().toLowerCase()] ?? null) : null;
			continue;
		}
		if (h?.level === 3 && tier) {
			end();
			cur = { name: h.text.trim(), tier, lines: [line] };
			continue;
		}
		if (cur) cur.lines.push(line);
	}
	end();
	return moves;
}

// The moves a multiclass move can take from another class at `level` (the level
// being reached): never another multiclass move; advanced moves once the level,
// less `lower`, is 2, mastery moves once it is 6.
export function multiclassOptions(moves, level, lower, classNames) {
	const at = level - lower;
	return moves.filter(
		(m) =>
			!parseMulticlass(m.lines.join('\n'), classNames) &&
			!/multiclass/i.test(m.name) &&
			(m.tier === 'starting' || (m.tier === 'advanced' && at >= 2) || (m.tier === 'mastery' && at >= 6)),
	);
}

// The body with `block` added right after the move you have that is headed
// `name` (not one still on offer), or at the end if there is none.
export function insertAfterMove(lines, name, block) {
	const parsed = parseChoices(lines);
	const inOption = new Set();
	for (const g of parsed.groups.values()) {
		if (g.kind === 'inline') continue;
		for (const o of g.options) for (let j = o.start; j < o.end; j++) inOption.add(j);
	}
	const want = name.trim().toLowerCase();
	let at = -1;
	for (let i = 0; i < lines.length; i++) {
		const h = !inOption.has(i) && parseHeading(lines[i]);
		if (h?.level === 3 && h.text.trim().toLowerCase() === want) at = i;
	}
	if (at === -1) return [...lines, '', ...block];
	let end = at + 1;
	while (end < lines.length) {
		const h = parseHeading(lines[end]);
		if (h && h.level <= 3) break;
		end++;
	}
	while (end > at + 1 && !lines[end - 1].trim()) end--;
	return [...lines.slice(0, end), '', ...block, ...lines.slice(end)];
}
