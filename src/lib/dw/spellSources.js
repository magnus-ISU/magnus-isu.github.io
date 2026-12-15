// A spell list page is a series of h2 groups ("Cantrips", "Level 1", …) of h3
// spells. A class's own markdown names the page its options come from:
//
//   ## Spell Options :: Wizard Spells ::
//   You start out with the cantrips, …
//
// "Wizard Spells" is the page spells/Wizard_Spells.md, and the trailing "::"
// starts the section collapsed, as on any h2. "(?>Spells)" makes the spells
// options, picked into "## Spells"; without a destination they go to the
// page's last word ("Wizard Spells" → "Spells"). Only the heading and its
// intro are stored: the spells are read from the page each time the sheet is
// shown (expandSpellSources), so editing the page changes every sheet. A spell
// already somewhere else on the sheet isn't offered again. A pick is saved by
// compacting the text back down to the heading and its intro.
//
// Without a choice marker, "## Spells :: Wizard Spells" stands for the page's
// first group (the cantrips): written into a new sheet as it's made, so the
// spells can be marked prepared, and shown as such on the class's page.

import { formatHeading, parseHeading } from './headings.js';
import { collapseTooltips } from './tooltips.js';

const isBlank = (l) => !l.trim();
// "*A playbook by …*", "*By …*"
export const CREDIT_RE = /^\*(?:A playbook )?by\b.*\*$/i;

export function trimEnd(lines) {
	const out = lines.slice();
	while (out.length && isBlank(out[out.length - 1])) out.pop();
	return out;
}

// Remove and return a document's closing credit line, if it has one.
export function takeCredit(lines) {
	let i = lines.length - 1;
	while (i >= 0 && isBlank(lines[i])) i--;
	if (i < 0 || !CREDIT_RE.test(lines[i].trim())) return null;
	const credit = lines[i].trim();
	lines.length = i;
	while (lines.length && isBlank(lines[lines.length - 1])) lines.pop();
	return credit;
}

// The groups of a spell page, each spell's heading tagged with the group it
// came from (unless it already says), and the page's credit. What follows the
// page's last "---" (notes such as Concentration) is for reading the page.
export function parseSpellPage(raw) {
	let lines = collapseTooltips(raw).split('\n');
	const lastRule = lines.findLastIndex((l) => /^---\s*$/.test(l));
	if (lastRule >= 0) lines = lines.slice(0, lastRule);
	const credit = takeCredit(lines);
	const title = parseHeading(lines.find((l) => /^#\s/.test(l)) ?? '')?.text ?? '';
	const groups = [];
	let group = null;
	let spell = null;
	for (const line of lines) {
		const h = parseHeading(line);
		if (h?.level === 1) {
			group = spell = null;
		} else if (h?.level === 2) {
			group = { name: h.text, intro: [], spells: [] };
			groups.push(group);
			spell = null;
		} else if (h?.level === 3 && group) {
			const tagged = TAG_RE.test(line) || /\b(?:cantrip|rote|level\s+\d+)\b/i.test(h.text);
			const tag = /\d/.test(group.name) ? group.name : group.name.replace(/s$/, '');
			spell = [
				tagged ? line.trimEnd() : `${line.trimEnd()} [→${tag}]`,
			];
			group.spells.push(spell);
		} else if (spell) {
			spell.push(line);
		} else if (group) {
			group.intro.push(line);
		}
	}
	return { title, groups, credit };
}

// The options lines for `groups`: each group's spells, a rule between groups.
export function optionLines(groups) {
	return groups
		.filter((g) => g.spells.length)
		.flatMap((g, i) => [
			...(i ? ['---', ''] : []),
			...g.spells.flatMap((s) => [...trimEnd(s), '']),
		]);
}

// A spell heading's tag, right-aligned: "### Fireball [→Level 3]".
// Sheets saved before this used <span style="float:right">Level 3</span>.
const TAG_RE = /\[→([^\]]*)\](?!\()|<span[^>]*>([^<]*)</;
const tagOf = (line) => {
	const m = line.match(TAG_RE);
	return m && (m[1] ?? m[2]).trim();
};

// "### Fireball [→Level 3]" → "Fireball"
const spellName = (line) =>
	parseHeading(line)
		?.text.replace(/\s*(\[→|<span).*$/, '')
		.trim() ?? '';

// "Wizard Spells" → "spells/Wizard_Spells"
export const sourceFile = (source) => `spells/${source.trim().replace(/\s+/g, '_')}`;

// Where a picked spell goes: the page's last word ("Wizard Spells" → "Spells",
// "Cleric Miracles" → "Miracles").
const destOf = (title, source) => (title || source).trim().split(/\s+/).at(-1);

function sectionEnd(lines, from) {
	for (let i = from; i < lines.length; i++) if (/^#{1,2}\s/.test(lines[i])) return i;
	return lines.length;
}

// The sections of `lines` that take their spells from a page, in order:
// { at, end, h }. With a choice marker ("## Spell Options (?>Spells) :: Wizard
// Spells") the section offers the page's spells to pick from; without one
// ("## Spells :: Wizard Spells") it holds the page's first group, the spells
// a caster knows from the start.
export function sourceSections(lines) {
	const found = [];
	for (let i = 0; i < lines.length; i++) {
		const h = /^##\s/.test(lines[i]) ? parseHeading(lines[i]) : null;
		if (h?.level === 2 && h.source) found.push({ at: i, end: sectionEnd(lines, i + 1), h });
	}
	return found;
}

// The page's first group, for a "## Spells :: Wizard Spells" section: the
// lines to follow its intro.
export function knownSpellLines(page) {
	const first = page?.groups[0];
	return first ? optionLines([first]) : [];
}

// Fill each "## … :: Page" section of `lines` with that page's spells.
// `getPage(source)` returns the page's markdown (or null).
//   pick: options keep their choice marker, and leave out spells the document
//         already has (picked, or known from the start). Without it they're
//         the whole list, to read.
//   collapsed: true/false overrides the headings' own "::".
//   known: false leaves out the sections of spells known from the start; the
//         options then hold them too (a class's page: one list to read).
// Returns the new lines; `generated`, the indexes of the lines that were filled
// in; and `compact`, which turns lines edited from these (a pick) back into
// stored text: each section's own lines, and whatever was added after them.
export function expandSpellSources(lines, getPage, { pick = true, collapsed, known = true } = {}) {
	const found = sourceSections(lines);
	if (!found.length) return { lines, generated: new Set(), compact: (l) => l };

	const pages = found.map(({ h }) => {
		const raw = getPage(h.source);
		return raw ? parseSpellPage(raw) : null;
	});
	// Known spells first: options leave them out.
	const fill = found.map(({ h }, k) => (h.choice || !known ? null : knownSpellLines(pages[k])));
	const had = new Set();
	for (const f of fill) for (const l of f ?? []) if (/^###\s/.test(l)) had.add(spellName(l));
	if (pick) {
		lines.forEach((l, i) => {
			const own = found.find((s) => s.h.choice && i > s.at && i < s.end);
			if (!own && /^###\s/.test(l)) had.add(spellName(l));
		});
	}
	found.forEach(({ h }, k) => {
		if (!h.choice) return;
		const groups = (pages[k]?.groups ?? []).map((g) => ({
			...g,
			spells: g.spells.filter((s) => !had.has(spellName(s[0]))),
		}));
		fill[k] = [...(pages[k]?.credit ? [pages[k].credit, ''] : []), ...optionLines(groups)];
	});

	const out = [];
	const generated = new Set();
	const kept = []; // per section: [own lines, filled-in lines]
	let k = 0;
	for (let i = 0; i < lines.length; i++) {
		const s = found[k];
		if (!s || i !== s.at) {
			out.push(lines[i]);
			continue;
		}
		const { h, end } = s;
		if (!h.choice && !known) {
			kept.push([0, 0, false]);
			i = end - 1;
			k++;
			continue;
		}
		const own = lines.slice(i + 1, end);
		const gap = own.length && !isBlank(own.at(-1)) ? [''] : [];
		const choice = h.choice
			? pick && fill[k].some((l) => /^###\s/.test(l))
				? { ...h.choice, dest: h.choice.dest ?? destOf(pages[k]?.title, h.source) }
				: null
			: null;
		out.push(formatHeading({ ...h, choice, collapsed: collapsed ?? h.collapsed }), ...own);
		for (const l of [...gap, ...fill[k]]) {
			generated.add(out.length);
			out.push(l);
		}
		kept.push([own.length, gap.length + fill[k].length, !!h.choice]);
		i = end - 1;
		k++;
	}

	function compact(edited) {
		const res = [];
		let n = 0;
		for (let i = 0; i < edited.length; i++) {
			const h = /^##\s/.test(edited[i]) ? parseHeading(edited[i]) : null;
			if (!(h?.level === 2 && h.source && n < kept.length)) {
				res.push(edited[i]);
				continue;
			}
			const [ownLen, fillLen, isOptions] = kept[n];
			const end = sectionEnd(edited, i + 1);
			res.push(lines[found[n].at], ...edited.slice(i + 1, i + 1 + ownLen));
			// Options: the rest was all filled in, picks only take from it.
			// Known spells: picks are added after what was filled in.
			if (!isOptions) res.push(...edited.slice(i + 1 + ownLen + fillLen, end));
			i = end - 1;
			n++;
		}
		return placePick(res, lines);
	}
	return { lines: out, generated, compact };
}

// A spell's level, from the tag its heading carries: "Level 3" → 3; rotes,
// cantrips ("Cantrip", "Illusion 0") and whispers → 0. Null for a heading
// without one.
function rankOf(line) {
	const tag = tagOf(line);
	if (tag == null) return null;
	return /whisper|cantrip|rote/i.test(tag) ? 0 : Number(tag.match(/\d+/)?.[0] ?? 0);
}

// Its group: the level, or for level 0 which kind it is, since rotes,
// cantrips and whispers each go in a group of their own.
function groupKey(line) {
	const tag = tagOf(line) ?? '';
	return /whisper/i.test(tag) ? 'whisper' : /rote/i.test(tag) ? 'rote' : String(rankOf(line));
}

// Where `l` ends: the next heading or rule, less trailing blanks.
function blockEnd(lines, from) {
	let j = from + 1;
	while (j < lines.length && !/^#{1,3}\s/.test(lines[j]) && !/^---\s*$/.test(lines[j])) j++;
	while (j > from + 1 && isBlank(lines[j - 1])) j--;
	return j;
}

// A pick lands at the end of its section. Move it in among the spells of its
// level (after the last of its level or lower), with a rule between it and
// a neighbouring spell of another level. Spells are told apart by position,
// so two of the same name don't get in each other's way.
export function placePick(lines, before) {
	let p = 0;
	while (p < lines.length && p < before.length && lines[p] === before[p]) p++;
	let s = 0;
	while (s < lines.length - p && s < before.length - p && lines.at(-1 - s) === before.at(-1 - s))
		s++;
	let from = p;
	let to = lines.length - s;
	while (from < to && isBlank(lines[from])) from++;
	while (to > from && isBlank(lines[to - 1])) to--;
	if (from >= to || !/^###\s/.test(lines[from])) return lines;
	const rank = rankOf(lines[from]);
	if (rank == null) return lines;
	const block = lines.slice(from, to);

	let start = p;
	while (start > 0 && !/^#{1,2}\s/.test(lines[start - 1])) start--;
	const rest = [...lines.slice(0, p), ...lines.slice(lines.length - s)];
	const end = sectionEnd(rest, p);
	const spells = [];
	for (let i = start; i < end; i++)
		if (/^###\s/.test(rest[i]) && rankOf(rest[i]) != null) spells.push(i);
	if (!spells.length) return lines;

	// After the last of its group; a level-0 kind not there yet goes after the
	// other level-0 groups, in the order they were added.
	const key = groupKey(block[0]);
	const lower =
		spells.filter((i) => groupKey(rest[i]) === key).at(-1) ??
		spells.filter((i) => rankOf(rest[i]) <= rank).at(-1);
	const next = spells.find((i) => i > (lower ?? -1));
	const at = lower != null ? blockEnd(rest, lower) : next;
	// A rule between the pick and a spell beside it, unless one's there.
	const ruled = (a, b) => rest.slice(a, b).some((l) => /^---\s*$/.test(l));
	const ins = [];
	if (lower != null) {
		ins.push('');
		if (groupKey(rest[lower]) !== key) ins.push('---', '');
	}
	ins.push(...block);
	if (next != null && !ruled(at, next) && groupKey(rest[next]) !== key) ins.push('', '---');
	if (lower == null) ins.push('');
	return [...rest.slice(0, at), ...ins, ...rest.slice(at)];
}
