// "Choose one of these" markup.
//
//   [Hand | Close | Reach](?)      inline: the options are in the brackets
//   Choose two: (?2)               on a line: the lines / list items that
//                                  follow, up to a blank line, are the options
//   ## Background (?)              on a heading: its sub-headings are the
//                                  options, or its lines if it has none
//   You start with: (?*)           every option is yours: each click takes one
//   ## Advanced Moves (?>Starting Moves)
//                                  a picked option moves to that section
//   ## Starting Choices (?2>Starting Moves>Advanced Moves)
//                                  two picks move to Starting Moves; the
//                                  options left over then move to Advanced
//                                  Moves, and the emptied section goes
//
// Picking keeps the option and deletes the markup and the options not taken.
// Picked from a list, it moves up above the list — above the first of them,
// when several lists follow one another without a blank line between.
// A picked list item loses its bullet: it is no longer one of a list. Moved to
// another section it keeps it, to be one of the list of what was taken:
//
//   ## Techniques (?>Student of the Blade)
//   - **Burning**  Your attack lights anything flammable.
//
// An option heading can send itself elsewhere (see headings.js): picked from
// "## Mastery Moves (?>Starting Moves)", "### Elixir of Life (>Simple Brews)"
// leaves its heading behind and its body goes to the end of Simple Brews.
//
// See headings.js for the marker itself. This module finds the groups in a
// document (the renderer uses that to mark what is clickable) and rewrites the
// text when an option is picked.

import {
	CHOICE_MARKER_SRC,
	formatChoiceMarker,
	formatHeading,
	makeChoice,
	parseHeading,
	splitChoiceMarker,
} from './headings.js';
import { placePick } from './spellSources.js';

const INLINE_RE = new RegExp(
	String.raw`(?<!\\)\[((?:[^\[\]\\]|\\.|\[[^\[\]]*\])*)\]${CHOICE_MARKER_SRC}`,
	'g',
);

// Split on unescaped, top-level "|" (brackets like "[1 Weight]" may nest once).
function splitOptions(s) {
	const out = [];
	let cur = '';
	let depth = 0;
	for (let i = 0; i < s.length; i++) {
		const ch = s[i];
		if (ch === '\\' && i + 1 < s.length) {
			cur += ch + s[++i];
		} else if (ch === '|' && depth === 0) {
			out.push(cur);
			cur = '';
		} else {
			if (ch === '[') depth++;
			else if (ch === ']') depth--;
			cur += ch;
		}
	}
	out.push(cur);
	return out.map((o) => o.trim()).filter(Boolean);
}

// Inline choices in one line of source, in order.
export function findInlineChoices(line) {
	if (!line.includes('](?')) return [];
	const found = [];
	for (const m of line.matchAll(INLINE_RE)) {
		const options = splitOptions(m[1]);
		if (options.length < 2) continue;
		found.push({
			start: m.index,
			end: m.index + m[0].length,
			options,
			choice: makeChoice(m[2], m[3], m[4], m[5]),
		});
	}
	return found;
}

const isBlank = (l) => !l.trim();
// A line of nothing but <div> tags, as used to lay a list out in columns.
const LAYOUT_RE = /^\s*(?:<\/?div\b[^>]*>\s*)+$/i;
// An indented line under a list item continues that item (see renderMarkdown).
const isContinuation = (l) => /^\s{2,}\S/.test(l) && !/^\s*(?:[-*]|\d+\.)\s/.test(l);
// "---": a rule. Among an h2's moves it ends one set of columns and starts the
// next (see renderMarkdown), so it stands between options, part of none.
const RULE_RE = /^---+$/;

// Classify lines the way renderMarkdown consumes them, so that a marker inside
// a code fence, map block, blockquote or table is never treated as markup.
function classify(lines) {
	const kind = new Array(lines.length);
	const heads = new Array(lines.length);
	let inCode = false;
	let inMap = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const t = line.trim();
		if (inCode) {
			kind[i] = 'skip';
			if (/^```/.test(t)) inCode = false;
		} else if (inMap) {
			kind[i] = 'skip';
			if (/^---\s*$/.test(t)) inMap = false;
		} else if (/^```/.test(t)) {
			kind[i] = 'skip';
			inCode = true;
		} else if (/^---\s+Map:\s+(.+?)\s*$/.test(line)) {
			kind[i] = 'skip';
			inMap = true;
		} else if ((heads[i] = parseHeading(line))) {
			kind[i] = 'heading';
		} else if (!t) {
			kind[i] = 'blank';
		} else if (RULE_RE.test(t)) {
			kind[i] = 'rule';
		} else if (
			line.startsWith('>') ||
			t.startsWith('|') ||
			/^\s*<\/?(?:ul|ol|li|div|table|tr|td|th)[\s>]/i.test(line)
		) {
			kind[i] = 'skip';
		} else {
			kind[i] = 'text';
		}
	}
	return { kind, heads };
}

function sectionEnd(kind, heads, i) {
	for (let j = i + 1; j < kind.length; j++) {
		if (kind[j] === 'heading' && heads[j].level <= heads[i].level) return j;
	}
	return kind.length;
}

// Find every choice group in `lines`.
//
// Returns { groups, roles }:
//   groups: Map of id -> group. A prompt group's id is its prompt line number;
//           an inline group's id is "<line>:<n>" (n-th inline choice on it).
//   roles:  Map of line number -> { prompt?: group, option?: { group, index } }
//           for the lines the renderer has to treat specially.
export function parseChoices(lines) {
	const { kind, heads } = classify(lines);
	const groups = new Map();
	const roles = new Map();
	const role = (i) => {
		let r = roles.get(i);
		if (!r) roles.set(i, (r = {}));
		return r;
	};
	const promptOf = (i) =>
		kind[i] === 'text' ? splitChoiceMarker(lines[i].trimEnd()).choice : null;

	function addGroup(g) {
		if (!g.options.length) return;
		groups.set(g.id, g);
		role(g.prompt).prompt = g;
		g.options.forEach((o, index) => {
			const r = role(o.start);
			if (!r.option) r.option = { group: g, index };
		});
	}

	for (let i = 0; i < lines.length; i++) {
		if (kind[i] === 'heading' && heads[i].choice) {
			const h = heads[i];
			const end = sectionEnd(kind, heads, i);
			const children = [];
			for (let j = i + 1; j < end; j++) {
				if (kind[j] === 'heading' && heads[j].level === h.level + 1) children.push(j);
			}
			// Sub-headings as options need a level-2+ parent: an h1's h2s are
			// rendered as separate chunks and can't see their parent's marker.
			const blocks = h.level >= 2 && children.length > 0;
			const options = blocks
				? children.map((s, k) => {
						let stop = children[k + 1] ?? end;
						for (let j = s + 1; j < stop; j++) if (kind[j] === 'rule') stop = j;
						return { start: s, end: stop };
					})
				: [];
			// Without sub-headings the options are the heading's own lines, up
			// to the next heading of any level.
			let bodyEnd = end;
			if (!blocks) {
				for (let j = i + 1; j < end; j++) {
					if (kind[j] === 'heading') {
						bodyEnd = j;
						break;
					}
					if (kind[j] !== 'text') continue;
					const last = options[options.length - 1];
					if (last && last.end === j && isContinuation(lines[j])) last.end = j + 1;
					else options.push({ start: j, end: j + 1 });
				}
			}
			addGroup({
				id: String(i),
				kind: blocks ? 'blocks' : 'lines',
				heading: true,
				prompt: i,
				end: bodyEnd,
				choice: h.choice,
				options,
			});
		} else if (kind[i] === 'text') {
			const choice = promptOf(i);
			if (!choice) continue;
			const options = [];
			let j = i + 1;
			const isOption = (k) => k < lines.length && kind[k] === 'text' && !promptOf(k);
			for (;;) {
				// Layout-only <div> lines (columns) may stand between options.
				let k = j;
				while (k < lines.length && LAYOUT_RE.test(lines[k])) k++;
				if (!isOption(k)) break;
				j = k;
				const last = options[options.length - 1];
				if (last && isContinuation(lines[j])) last.end = j + 1;
				else options.push({ start: j, end: j + 1 });
				j++;
			}
			// Columns wrapping the options belong to the group, so they go with it.
			const layout = options.length > 0 && LAYOUT_RE.test(lines[i + 1] ?? '');
			if (layout) while (j < lines.length && LAYOUT_RE.test(lines[j])) j++;
			const wrapped =
				layout &&
				/^\s*<div\b[^>]*>\s*$/i.test(lines[i - 1] ?? '') &&
				/^\s*<\/div>/i.test(lines[i + 1]);
			addGroup({
				id: String(i),
				kind: 'lines',
				heading: false,
				layout,
				...(wrapped ? { wrapStart: i - 1 } : {}),
				prompt: i,
				end: j,
				choice,
				options,
			});
		}
	}

	for (let i = 0; i < lines.length; i++) {
		if (kind[i] !== 'text' && kind[i] !== 'heading') continue;
		findInlineChoices(lines[i]).forEach((c, n) => {
			groups.set(`${i}:${n}`, { id: `${i}:${n}`, kind: 'inline', line: i, n, ...c });
		});
	}

	return { groups, roles, kind, heads };
}

function trimBlank(arr) {
	const out = arr.slice();
	while (out.length && isBlank(out[out.length - 1])) out.pop();
	while (out.length && isBlank(out[0])) out.shift();
	return out;
}

// Collapse runs of blank lines to one.
function squeeze(arr) {
	return arr.filter((l, i) => !(isBlank(l) && i > 0 && isBlank(arr[i - 1])));
}

// Append `block` to the end of `head` (lines ending just before a heading or
// the end of the document), keeping one blank line around heading blocks.
function appendBlock(head, block) {
	const out = head.slice();
	while (out.length && isBlank(out[out.length - 1])) out.pop();
	if (out.length && parseHeading(block[0])) out.push('');
	out.push(...block, '');
	return out;
}

// Rules left with nothing between them, or at either end, have no columns to
// separate any more.
function dropIdleRules(span) {
	if (!span.some((l) => RULE_RE.test(l.trim()))) return span;
	const parts = [[]];
	for (const l of span) {
		if (RULE_RE.test(l.trim())) parts.push([]);
		else parts[parts.length - 1].push(l);
	}
	return parts.filter((p) => p.some((l) => !isBlank(l))).flatMap((p, i) => (i ? ['---', ...p] : p));
}

// Move `block` to the end of the section headed `dest`. If there is no such
// section, one is created just before the h2 section containing line `near`,
// or at the end of the document when `near` is null.
function insertIntoSection(lines, dest, block, near) {
	const { kind, heads } = classify(lines);
	const want = dest.toLowerCase();
	let d = -1;
	for (let i = 0; i < lines.length; i++) {
		if (kind[i] === 'heading' && i !== near && heads[i].text.toLowerCase() === want) {
			d = i;
			break;
		}
	}
	if (d === -1) {
		let at = Math.min(near ?? lines.length, lines.length);
		if (near === null) {
			const head = lines.slice();
			while (head.length && isBlank(head[head.length - 1])) head.pop();
			return appendBlock([...head, ...(head.length ? [''] : []), `## ${dest}`], block);
		}
		for (let i = at; i >= 0; i--) {
			if (kind[i] === 'heading' && heads[i].level <= 2) {
				at = i;
				break;
			}
		}
		const made = [`## ${dest}`];
		if (parseHeading(block[0])) made.push('');
		return [...lines.slice(0, at), ...made, ...block, '', ...lines.slice(at)];
	}
	const end = sectionEnd(kind, heads, d);
	const tail = lines.slice(end);
	const out = appendBlock(lines.slice(0, end), block);
	if (!tail.length) out.pop();
	return [...out, ...tail];
}

function nearestHeading(parsed, line) {
	for (let i = line; i >= 0; i--) {
		if (parsed.kind[i] === 'heading') return i;
	}
	return -1;
}

function applyInline(lines, g, opt, parsed, header) {
	const chosen = g.options[opt];
	if (chosen === undefined) return null;
	const { count, dest } = g.choice;
	const line = lines[g.line];

	// Picking from a "Names" section names the character: the name also goes
	// into the header line, and since a character has one name, the section's
	// other lists of suggestions (one per race, say) are dropped.
	const hIdx = nearestHeading(parsed, g.line);
	const naming = header?.setName && hIdx >= 0 && /^names?$/i.test(parsed.heads[hIdx].text);

	const rest = g.options.filter((_, k) => k !== opt);
	const remaining = count - 1;
	const more = remaining > 0 && rest.length > 0;
	const restMarkup = more
		? `[${rest.join(' | ')}]${formatChoiceMarker({ ...g.choice, count: remaining })}`
		: '';
	const replacement = dest ? restMarkup : more ? `${chosen}, ${restMarkup}` : chosen;
	const out = lines.slice();
	out[g.line] = line.slice(0, g.start) + replacement + line.slice(g.end);
	if (naming) {
		header.setName(chosen);
		const end = sectionEnd(parsed.kind, parsed.heads, hIdx);
		const others = (l, i) => i > hIdx && i < end && i !== g.line && parsed.groups.has(`${i}:0`);
		return out.filter((l, i) => !others(l, i));
	}
	const placed = dest ? insertIntoSection(out, dest, [chosen], g.line) : out;
	// The choice is made: what was not taken moves on, if it has somewhere to go.
	return g.choice.rest && !more && rest.length
		? insertIntoSection(placed, g.choice.rest, rest, null)
		: placed;
}

function applyGroup(lines, g, opt, parsed) {
	const out = pickFromGroup(lines, g, opt, parsed);
	const { count, rest } = g.choice;
	const done = !(count - 1 > 0) || g.options.length <= 1;
	if (!out || !rest || !done) return out;
	// The choice is made: the options not taken move on instead of going away.
	const left = g.options
		.filter((x, k) => k !== opt && !(g.kind === 'blocks' && parsed.heads[x.start]?.moveTo === ''))
		.map((x) => trimBlank(lines.slice(x.start, x.end)));
	if (!left.length) return out;
	const block = g.kind === 'blocks' ? left.flatMap((b, i) => (i ? ['', ...b] : b)) : left.flat();
	return insertIntoSection(out, rest, block, null);
}

function pickFromGroup(lines, g, opt, parsed) {
	const o = g.options[opt];
	if (!o) return null;
	const { count, dest, rest } = g.choice;
	const remaining = count - 1;
	// `done`: this pick uses up the choice, so the options not taken go away.
	const done = !(remaining > 0) || g.options.length <= 1;
	// A list item that has been picked is no longer one of a list, unless the
	// picks gather in another section.
	const unbullet = (l) =>
		g.kind === 'lines' && !dest ? l.replace(/^\s*(?:[-*]|\d+\.)\s+/, '') : l;
	let chosen = trimBlank(lines.slice(o.start, o.end)).map(unbullet);
	// An option heading marked "(>Dest)" sends its body there, heading left behind.
	const moveTo = g.kind === 'blocks' ? parsed.heads[o.start]?.moveTo : null;
	if (moveTo) chosen = trimBlank(chosen.slice(1));
	// "(>)" only kept it out of the leftovers; once picked it has done its job.
	else if (moveTo === '') chosen[0] = formatHeading({ ...parsed.heads[o.start], moveTo: null });
	const target = moveTo || dest;
	// `done`: this pick uses up the choice (computed again below, for the span).
	const spanEnd =
		g.heading || (g.layout && (!(count - 1 > 0) || g.options.length <= 1))
			? g.end
			: g.options[g.options.length - 1].end;
	const before = lines.slice(0, g.prompt);
	const after = lines.slice(spanEnd);

	const optionLines = new Set();
	for (const x of g.options) for (let j = x.start; j < x.end; j++) optionLines.add(j);
	const inChosen = (j) => j >= o.start && j < o.end;

	const h = g.heading ? parsed.heads[g.prompt] : null;
	const nextChoice = { ...g.choice, count: remaining };
	let promptLine = null;
	if (h) {
		promptLine = formatHeading({ ...h, choice: done ? null : nextChoice });
	} else if (!done) {
		const { text } = splitChoiceMarker(lines[g.prompt].trimEnd());
		promptLine = `${text ? `${text} ` : ''}${formatChoiceMarker(nextChoice)}`;
	}

	// What is left of the group once the chosen option is lifted out.
	const leftover = [];
	for (let j = g.prompt + 1; j < spanEnd; j++) {
		if (inChosen(j)) continue;
		if (done && optionLines.has(j)) continue;
		if (done && g.layout && LAYOUT_RE.test(lines[j])) continue;
		leftover.push(lines[j]);
	}
	const withPrompt = (body) => (promptLine === null ? body : [promptLine, ...body]);
	const seam = (span) => {
		const s = squeeze(g.kind === 'blocks' ? dropIdleRules(span) : span);
		// Keep a blank line between a block and the heading that now follows it.
		if (s.length && !isBlank(s[s.length - 1]) && after.length && parseHeading(after[0])) {
			if (g.kind === 'blocks') s.push('');
		}
		return s;
	};

	if (target) {
		if (dest && h && done && Number.isFinite(count)) {
			// A section that was there to pick a few things out of has done its
			// job: it goes, heading, introduction and all. A stand-in keeps
			// its place while the pick is put where it belongs.
			const gone = `${'#'.repeat(h.level)} \x00`;
			const out = insertIntoSection([...before, gone, ...after], target, chosen, g.prompt);
			const at = out.indexOf(gone);
			out.splice(at, 1);
			if (at > 0 && isBlank(out[at - 1]) && (at === out.length || isBlank(out[at]))) {
				out.splice(at - 1, 1);
			}
			return out;
		}
		const out = [...before, ...seam(withPrompt(leftover)), ...after];
		return insertIntoSection(out, target, chosen, g.prompt);
	}

	if (!h) {
		// Line prompt: a pick moves above the prompt, out of the group — and
		// above any lists that run straight into this one, or it would land
		// among the options of the list before.
		const listOf = new Map();
		for (const x of parsed.groups.values()) {
			if (x.kind !== 'lines' || x.heading) continue;
			for (let j = x.prompt; j < x.end; j++) listOf.set(j, x);
		}
		// A prompt in a <div> of its own: picks go above the div, and the div
		// goes with the prompt once the choice is made.
		const wrapped = g.wrapStart != null;
		let top = wrapped ? g.wrapStart : g.prompt;
		while (listOf.has(top - 1)) top = listOf.get(top - 1).wrapStart ?? listOf.get(top - 1).prompt;
		return [
			...lines.slice(0, top),
			...chosen,
			...(wrapped && done ? lines.slice(top, g.wrapStart) : lines.slice(top, g.prompt)),
			...seam(withPrompt(leftover)),
			...after,
		];
	}

	// Heading prompt, choosing several: picks collect in a twin section with
	// the same heading and no marker, placed just before this one. The last
	// pick removes what is left of the marked section.
	let twin = -1;
	for (let i = g.prompt - 1; i >= 0; i--) {
		if (parsed.kind[i] !== 'heading') continue;
		const p = parsed.heads[i];
		if (p.level > h.level) continue;
		if (p.level === h.level && p.text === h.text && !p.choice) twin = i;
		break;
	}

	if (done) {
		if (twin >= 0) return [...appendBlock(before, chosen), ...after];
		// Single pick: the chosen option stays where it is.
		const body = [];
		for (let j = g.prompt + 1; j < spanEnd; j++) {
			if (optionLines.has(j) && !inChosen(j)) continue;
			if (j === o.start && moveTo === '') body.push(chosen[0]);
			else body.push(inChosen(j) ? unbullet(lines[j]) : lines[j]);
		}
		if (g.kind === 'blocks') {
			while (body.length && isBlank(body[body.length - 1])) body.pop();
			if (after.length) body.push('');
		}
		return [...before, promptLine, ...squeeze(body), ...after];
	}

	if (twin >= 0) {
		return [...appendBlock(before, chosen), ...seam(withPrompt(leftover)), ...after];
	}
	// First pick: start the twin, taking any intro text (the lines before the
	// first option) along with it.
	const introLen = g.kind === 'blocks' ? g.options[0].start - g.prompt - 1 : 0;
	const intro = trimBlank(leftover.slice(0, introLen));
	const twinHead = formatHeading({ ...h, choice: null, collapsed: false });
	const twinSection = appendBlock([twinHead, ...intro], chosen);
	const gap = g.kind === 'blocks' ? [''] : [];
	return [
		...before,
		...twinSection,
		promptLine,
		...gap,
		...seam(leftover.slice(introLen)),
		...after,
	];
}

// Pick option `optIndex` of group `id` in a document body (an array of lines).
// `header.setName(name)` is called when a character name is picked, and
// `header.levelUp()` when the choice is marked "[Level Up]" (an advanced
// move). Returns the new lines, or null if the group or option no longer
// exists.
export function pickChoice(lines, id, optIndex, header) {
	const parsed = parseChoices(lines);
	const g = parsed.groups.get(String(id));
	if (!g) return null;
	const out =
		g.kind === 'inline'
			? applyInline(lines, g, optIndex, parsed, header)
			: applyGroup(lines, g, optIndex, parsed);
	if (out && /^level up$/i.test(g.choice.effect ?? '')) header?.levelUp?.();
	return out;
}

// "(?*>Dest) text": a choice with no body of its own, its one option the
// rest of the line. Like any "*" choice it takes itself once it's no longer
// inside an option waiting to be picked (picking a background, say), and
// the text goes to the end of Dest; "$" is the end of the document. Lines in a
// row going to the same place go together. Never shown.
//
//   ### Elf
//   Detect Magic is a cantrip for you.
//   (?*>Spells) ### Detect Magic [→Divination 0]
//   (?*>Spells) One of your senses is briefly attuned to magic. …
//
//   ### Acolyte
//   (?*>$) ## Cleric Miracles (?>Spells) :: Cleric Miracles ::
export const APPEND_RE = /^\(\?\*>([^)]*)\)\s+/;

// "(?+) Name": once free (like "(?*>Dest)"), take the option headed Name from
// whatever choice offers it, as if clicked but without the choice's effect: a
// background that grants an advanced move doesn't level you up. The line
// itself goes away, done or not. Never shown.
// "(?-) Name" is the same, but drops the option instead: something you already
// have, so it is no longer on offer. A move headed Name that you already have
// goes too.
//
//   ### Swordmage
//   Take the mastery move **Warrior of the Mind**.
//   (?+) Warrior of the Mind
//
//   ### Human
//   …
//   (?-) Half-Elven (Human)
export const TAKE_RE = /^\(\?([+-])\)\s+(.*?)\s*$/;

// "(?damage+1)" / "(?damage-1)": once free, the damage die goes a size up or
// down (d6 → d8). "(?damage+) 1d8" adds a roll beside the damage roll (a
// heal, say), and "(?damage+) +d4" one of the damage die plus that (d10 →
// d10+d4 beside d10); "(?damage-) …" takes such a roll away again. They change the sheet's header (see damage.js),
// which autoResolve leaves to its caller: the changes go into `effects`.
// Never shown.
//
//   ### A Warring Kingdom
//   … Additionally, increase your damage die.
//   (?damage+1)
// Indented, it can go in a list item (a brew), as one of its lines.
export const DAMAGE_RE = /^\s*\(\?damage([+-])(1)?\)\s*(.*?)\s*$/i;

// "(?load+2)": once free, the header's Base Load goes up by 2, the same way.
export const LOAD_RE = /^\s*\(\?load([+-]\d+)\)\s*$/i;

// A line that changes the header, and is never shown.
export const isEffectLine = (line) => DAMAGE_RE.test(line) || LOAD_RE.test(line);

// "*Replaces Duelist's Parry*", on a mastery move: once taken, the move it
// replaces leaves the sheet, or the list of advanced moves (see autoResolve).
const REPLACES_RE = /^\s*\*+Replaces\s+(.+?)\*+\s*$/i;

function takeByName(lines, name, remove) {
	const norm = normName;
	const want = norm(name);
	for (;;) {
		const parsed = parseChoices(lines);
		const inOption = new Set();
		let found = null;
		for (const g of parsed.groups.values()) {
			if (g.kind === 'inline') continue;
			for (const o of g.options) for (let j = o.start; j < o.end; j++) inOption.add(j);
			if (found || g.kind !== 'blocks') continue;
			const k = g.options.findIndex((o) => norm(parsed.heads[o.start]?.text ?? '') === want);
			if (k !== -1) found = { g, k };
		}
		if (found && !remove) return applyGroup(lines, found.g, found.k, parsed) ?? lines;
		if (found) {
			const o = found.g.options[found.k];
			lines = [...lines.slice(0, o.start), ...lines.slice(o.end)];
			continue;
		}
		if (!remove) return lines;
		// "(?-)" also drops a move you already have.
		const own = ownedSection(lines, parsed, inOption, want);
		if (!own) return lines;
		lines = [...lines.slice(0, own.start), ...lines.slice(own.end)];
	}
}

const normName = (s) => s.trim().replace(/[’‘]/g, "'").toLowerCase();

// The section of a move you have (not one on offer) headed `want`, already
// normalized: from its heading to the next heading as deep or deeper.
function ownedSection(lines, parsed, inOption, want) {
	const start = lines.findIndex(
		(l, i) =>
			!inOption.has(i) &&
			parsed.kind[i] === 'heading' &&
			parsed.heads[i].level >= 3 &&
			normName(parsed.heads[i].text) === want,
	);
	return start === -1 ? null : { start, end: sectionAfter(parsed, start) };
}

function sectionAfter(parsed, start) {
	const lvl = parsed.heads[start].level;
	let end = start + 1;
	while (end < parsed.kind.length && !(parsed.kind[end] === 'heading' && parsed.heads[end].level <= lvl)) end++;
	return end;
}

// A move with "*Replaces Name*" on line `at` takes the place of Name, if you
// have it: Name goes, and the move moves to where Name was.
function replaceInPlace(lines, parsed, inOption, at, name) {
	const old = ownedSection(lines, parsed, inOption, normName(name));
	if (!old) return null;
	let start = at;
	while (start >= 0 && parsed.kind[start] !== 'heading') start--;
	if (start < 0 || start === old.start) return null;
	const end = sectionAfter(parsed, start);
	const move = trimBlank(lines.slice(start, end));
	// Keep the blank lines that followed Name, so the spacing stays as it was.
	const oldBody = lines.slice(old.start, old.end);
	let tail = oldBody.length;
	while (tail > 0 && isBlank(oldBody[tail - 1])) tail--;
	const at2 = (i) => (i < start ? i : i - (end - start));
	const without = [...lines.slice(0, start), ...lines.slice(end)];
	const s = at2(old.start);
	return [...without.slice(0, s), ...move, ...oldBody.slice(tail), ...without.slice(s + (old.end - old.start))];
}

// Take every option of each "*" choice ("You start with: (?*)", "(?*>Book of
// Brews)") that stands on its own: one inside an option not yet picked waits
// until that option is taken. Returns the new lines (the same array if there
// was nothing to take).
export function autoResolve(lines, effects = []) {
	for (let guard = 0; guard < 1000; guard++) {
		const parsed = parseChoices(lines);
		const inOption = new Set();
		for (const g of parsed.groups.values()) {
			if (g.kind === 'inline') continue;
			for (const o of g.options) for (let j = o.start; j < o.end; j++) inOption.add(j);
		}
		const effect = lines.findIndex(
			(l, i) => isEffectLine(l) && !inOption.has(i) && parsed.kind[i] !== 'skip',
		);
		if (effect !== -1) {
			const load = lines[effect].match(LOAD_RE);
			if (load) effects.push({ load: +load[1] });
			else {
				const [, sign, step, value] = lines[effect].match(DAMAGE_RE);
				effects.push({ sign, step: !!step, value });
			}
			lines = [...lines.slice(0, effect), ...lines.slice(effect + 1)];
			continue;
		}
		const take = lines.findIndex(
			(l, i) => TAKE_RE.test(l) && !inOption.has(i) && parsed.kind[i] !== 'skip',
		);
		if (take !== -1) {
			const [, sign, name] = lines[take].match(TAKE_RE);
			lines = takeByName([...lines.slice(0, take), ...lines.slice(take + 1)], name, sign === '-');
			continue;
		}
		// "*Replaces Name*" works like "(?-) Name", but stays to be read, so it
		// only counts while Name is still on the sheet.
		let replaced = null;
		for (let i = 0; i < lines.length && !replaced; i++) {
			const m = !inOption.has(i) && parsed.kind[i] === 'text' && lines[i].match(REPLACES_RE);
			if (!m) continue;
			const swapped = replaceInPlace(lines, parsed, inOption, i, m[1]);
			if (swapped) {
				replaced = swapped;
				break;
			}
			const next = takeByName(lines, m[1], true);
			if (next.length !== lines.length) replaced = next;
		}
		if (replaced) {
			lines = replaced;
			continue;
		}
		const free = lines.findIndex(
			(l, i) => APPEND_RE.test(l) && !inOption.has(i) && parsed.kind[i] !== 'skip',
		);
		if (free !== -1) {
			const dest = lines[free].match(APPEND_RE)[1].trim();
			let end = free;
			while (end < lines.length && lines[end].match(APPEND_RE)?.[1].trim() === dest) end++;
			const block = lines.slice(free, end).map((l) => l.replace(APPEND_RE, ''));
			const rest = [...lines.slice(0, free), ...lines.slice(end)];
			if (dest === '$' || !dest) {
				while (rest.length && isBlank(rest.at(-1))) rest.pop();
				lines = [...rest, '', ...block, ''];
			} else {
				lines = placePick(insertIntoSection(rest, dest, block, null), rest);
			}
			continue;
		}
		let next = null;
		for (const g of parsed.groups.values()) {
			if (!g.choice.auto || !g.options.length) continue;
			if (inOption.has(g.kind === 'inline' ? g.line : g.prompt)) continue;
			next = pickChoice(lines, g.id, 0);
			if (next) break;
		}
		if (!next) return lines;
		lines = next;
	}
	return lines;
}
