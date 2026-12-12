// Turns a class's markdown (and, for casters, its spell list) into the text of
// a new character sheet.

import { autoResolve } from './choices.js';
import { formatHeading, headingBreaks, parseHeading } from './headings.js';
import {
	knownSpellLines,
	optionLines,
	parseSpellPage,
	sourceSections,
	takeCredit,
	trimEnd,
} from './spellSources.js';
import { collapseTooltips } from './tooltips.js';

const DEFAULT_STATS = 'STR 2, DEX 1, CON 1, INT 0, WIS 0, CHA -1';

const isBlank = (l) => !l.trim();
// takeCredit (spellSources.js) drops a class's closing credit line: left at the
// end it would be the tail of the last move, and travel with it when picked.

// Join the hard-wrapped lines of each paragraph in sections that break on
// every newline (Gear, Bonds…). SRD text is wrapped at 80 columns, which would
// otherwise turn every wrap into a line break on the sheet.
function unwrapBreakSections(lines) {
	const out = [];
	let unwrapLevel = 0; // level of the auto-break heading we are under, or 0
	let joinable = false; // the previous output line is paragraph text
	for (const line of lines) {
		const h = parseHeading(line);
		if (h) {
			if (unwrapLevel && h.level <= unwrapLevel) unwrapLevel = 0;
			if (headingBreaks(h)) unwrapLevel = h.level;
			out.push(line);
			joinable = false;
			continue;
		}
		const plain = line.trim() && !/^\s*(?:[-*>|]|\d+\.\s|```)/.test(line);
		if (unwrapLevel && plain && joinable) {
			out[out.length - 1] = `${out[out.length - 1].trimEnd()} ${line.trim()}`;
		} else {
			out.push(line);
		}
		// A list item's wrapped continuation joins it too.
		joinable = !!line.trim() && !/^\s*(?:[>|]|```)/.test(line);
	}
	return out;
}

const h2At = (lines, i) => {
	const h = lines[i]?.startsWith('## ') ? parseHeading(lines[i]) : null;
	return h?.level === 2 ? h : null;
};

// Index of the first line at or after `from` that starts a new h1/h2 section.
function nextSection(lines, from) {
	for (let i = from; i < lines.length; i++) {
		if (/^#{1,2}\s/.test(lines[i])) return i;
	}
	return lines.length;
}

// Insert `block` at `at`, with exactly one blank line on either side of it.
function insertBlock(lines, at, block) {
	const before = trimEnd(lines.slice(0, at));
	const after = lines.slice(at);
	while (after.length && isBlank(after[0])) after.shift();
	return [
		...before,
		...(before.length ? [''] : []),
		...trimEnd(block),
		...(after.length ? [''] : []),
		...after,
	];
}

// On the sheet the first group of a class's spell page — the spells every
// caster of the class has — becomes "## Spells", and the others are its
// options. A class whose markdown has a "## Spell Options :: Page" section
// (see spellSources.js) keeps just that: the options are read from the page
// whenever the sheet is shown. Otherwise (the SRD casters) they're written in
// as one collapsed "## Spell Options" from which a spell is picked into
// "## Spells". Since the groups are flattened, each spell's heading says which
// one it came from, and a rule between the groups keeps each level's spells in
// columns of their own.
//
// `heading` renames "Spells" ("Miracles", "Bindings"). With `emptyNote` the
// class knows no spells to begin with: its section holds just that note, and
// the first group is offered with the rest. `note` heads the section without
// emptying it. `collapsed` starts that section collapsed.
function spellSections({ raw, heading = 'Spells', emptyNote = '', note = '', collapsed = false }) {
	const { groups, credit } = parseSpellPage(raw);
	if (!groups.length) return null;
	const known = emptyNote ? { intro: [emptyNote], spells: [] } : groups[0];
	const rest = emptyNote ? groups : groups.slice(1);
	const intro = trimEnd([...(note ? [note, ''] : []), ...known.intro]).filter(
		(l, i, a) => !(isBlank(l) && (i === 0 || isBlank(a[i - 1]))),
	);
	return {
		spells: [
			formatHeading({ level: 2, text: heading, collapsed }),
			...intro,
			'',
			...known.spells.flatMap((s) => [...trimEnd(s), '']),
		],
		options: [
			formatHeading({
				level: 2,
				text: 'Spell Options',
				choice: { count: Infinity, dest: heading },
				collapsed: true,
			}),
			...(credit ? [credit] : []),
			'',
			...optionLines(rest),
		],
	};
}

// Reorder/adjust a class's markdown for use on the character sheet:
// - the "# The Class" title becomes a collapsed h2: the description is there to
//   read once, not to scroll past every session
// - the closing credit is dropped
// - "## Gear" moves to the top, right after the description
// - "Advanced Moves" / "Mastery Moves" start collapsed
// - casters get "## Spells" after "## Stats" and, unless the class links its
//   options ("## Spell Options :: Page"), a collapsed "## Spell Options" at the
//   end
function transformClassForSheet(
	raw,
	{ hardWrapped = false, spells: spellList = null, getPage = null } = {},
) {
	let lines = raw.split('\n');
	if (hardWrapped) lines = unwrapBreakSections(lines);
	// The playbook's credit is for the class page, not a sheet: dropped, so that
	// "(?*>$)" sections land at the true end.
	takeCredit(lines);

	const gearStart = lines.findIndex((_, i) => /^gear\b/i.test(h2At(lines, i)?.text ?? ''));
	let gear = [];
	if (gearStart !== -1)
		gear = lines.splice(gearStart, nextSection(lines, gearStart + 1) - gearStart);
	// The description runs up to the first h2.
	let top = lines.findIndex((l) => /^##\s/.test(l));
	if (top === -1) top = lines.length;
	if (gear.length) lines = insertBlock(lines, top, gear);

	// On a sheet "Starting Moves" is just "Moves". The classes send what you
	// take there themselves ("## Background (?1>Moves)"); an SRD class's
	// ">Starting Moves" is pointed at it too.
	const toMoves = (s) => (s && /^starting\s+moves$/i.test(s.trim()) ? 'Moves' : s);
	for (let i = 0; i < lines.length; i++) {
		let h = h2At(lines, i);
		if (!h) continue;
		if (/^starting\s+moves$/i.test(h.text)) h = { ...h, text: 'Moves' };
		if (h.choice?.dest || h.choice?.rest) {
			h = { ...h, choice: { ...h.choice, dest: toMoves(h.choice.dest), rest: toMoves(h.choice.rest) } };
			if (!h.choice.rest) delete h.choice.rest;
		}
		if (/^(?:Advanced|Mastery)\s+Moves$/i.test(h.text)) h = { ...h, collapsed: true };
		lines[i] = formatHeading(h);
	}

	const spells = spellList?.raw ? spellSections(spellList) : null;
	if (spells) {
		let at = lines.findIndex((_, i) => /^stats$/i.test(h2At(lines, i)?.text ?? ''));
		if (at !== -1) at = nextSection(lines, at + 1);
		else at = lines.findIndex((_, i) => /^advanced\s+moves$/i.test(h2At(lines, i)?.text ?? ''));
		if (at === -1) at = lines.length;
		lines = insertBlock(lines, at, spells.spells);
		const linked = lines.some((l) => /^##\s/.test(l) && parseHeading(l)?.source);
		if (!linked) lines = insertBlock(lines, lines.length, spells.options);
	}

	// "## Spells :: Wizard Spells": the spells known from the start, written in
	// (see spellSources.js). Options sections stay as they are, to be filled in
	// whenever the sheet is shown.
	if (getPage) {
		for (const { at, end, h } of sourceSections(lines).reverse()) {
			if (h.choice) continue;
			const raw = getPage(h.source);
			const own = trimEnd(lines.slice(at + 1, end));
			const known = h.collapsed
				? [] // collapsed: not known yet (the druid has to learn to cast)
				: knownSpellLines(raw ? parseSpellPage(raw) : null);
			lines.splice(
				at,
				end - at,
				formatHeading({ ...h, source: null }),
				...own,
				...(own.length ? [''] : []),
				...known,
			);
		}
	}

	const title = lines.findIndex((l) => /^#\s/.test(l));
	if (title !== -1) {
		lines[title] = formatHeading({ ...parseHeading(lines[title]), level: 2, collapsed: true });
	}

	return lines.join('\n');
}

// opts.hardWrapped: the source wraps paragraphs at a fixed width (the SRD).
// opts.spells: the class's spell list, if it has one:
//   { raw, heading, emptyNote, collapsed }
//   (see spellSections).
// opts.extraDamage: a second damage formula for the header ("2d4").
// opts.stats: the class's suggested stat line ("STR 2, DEX 1, …").
export function buildCharacterSheet(raw, artUrl, opts = {}) {
	// Extract class name from "# The Fighter" → "Fighter"
	const nameMatch = raw.match(/^#\s+(?:The\s+)?(.+)/m);
	const className = nameMatch ? nameMatch[1].trim() : 'Unknown';

	// Base HP at CON 0. Homebrew lists it directly ("HP: 13+Constitution");
	// the SRD lists HP before its Constitution score ("maximum HP is 4+Constitution"), so add 9.
	const homebrewHp = raw.match(/HP:\s*(\d+)\s*\+/i);
	const srdHp = raw.match(/maximum HP is (\d+)\+/i);
	const baseHp = homebrewHp ? +homebrewHp[1] : (srdHp ? +srdHp[1] : 0) + 9;

	// Extract Damage from "Damage: dX" or "Your base damage is dX."
	const dmgMatch = raw.match(/Damage:\s*(d\d+)/i) || raw.match(/base damage is (d\d+)/i);
	const damage = [dmgMatch ? dmgMatch[1] : 'd6', opts.extraDamage].filter(Boolean).join(';');

	// Extract Load from "Load: X+STR" or "Your load is X+Str"
	const loadMatch = raw.match(/Load:\s*(\d+)\s*\+/i) || raw.match(/load is (\d+)\+/i);
	const baseLoad = loadMatch ? +loadMatch[1] : 0;

	const stats = opts.stats || DEFAULT_STATS;
	const con = +(stats.match(/CON\s*([+-]?\d+)/i)?.[1] ?? 0);
	const initialMaxHp = baseHp + 3 * con;

	const header = [
		`The ${className}, ${className} 1`,
		`EXP 0, Base HP ${baseHp}, Armor 0, Damage ${damage}, Base Load ${baseLoad}, HP ${initialMaxHp}`,
		stats,
		artUrl || '',
	].join('\n');

	// What every character starts with ("You start with: (?*)") is taken already.
	const body = autoResolve(collapseTooltips(transformClassForSheet(raw, opts)).split('\n'));
	// eslint-disable-next-line no-control-regex
	return `${header}\n${body.join('\n').replace(/\x01/g, '\n')}`;
}
