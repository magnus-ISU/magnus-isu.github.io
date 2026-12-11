// Heading lines carry a few trailing markers. In canonical order:
//
//   ## Text (?2>Dest>Rest)  ::
//
//   (?…)   choice marker — the items below are options (see choices.js)
//   (>Dest) move-to marker, on an option's own heading: when picked, the
//          option's body (without its heading) moves to the section called
//          Dest instead of wherever its choice would put it. An empty "(>)"
//          keeps the option out of the leftovers a ">Rest" choice passes on
//   "  "   two or more trailing spaces — break mode: every newline in the
//          section renders as a line break
//   :: Src options from the page Src (h2 only, before the collapsed marker):
//          "## Spell Options :: Wizard Spells ::" — see spellSources.js
//   ::     collapsed (h2 only)
//   ###    glowing (h3 only)
//
// Everything that reads or rewrites a heading line goes through parseHeading /
// formatHeading, so toggling one marker can never drop another.

// --- Choice marker: (?)  (?2)  (?*)  (?>Dest)  (?*>Dest)  (?2>Dest)  (?2>Dest>Rest) ---
// A count means "choose that many". "*" means "all of them": every option is
// taken on its own, without a click, once the marker is no longer inside an
// option not yet picked (see autoResolve in choices.js).
// ">Dest" means "a picked item moves to the end of the section called Dest".
// With a destination and no count the choice is open-ended, clicked one at a
// time. An open-ended choice never deletes an option; its marker goes when
// the last one is taken.
// A second ">Rest" means "once the choice is made, the options not taken move
// to the end of the section called Rest" instead of being deleted.
// Captures: count, Dest, Rest.
export const CHOICE_MARKER_SRC = String.raw`\(\?(\d+|\*)?(?:\[([^\[\]()]*)\])?(?:\s*>\s*([^()>]*?))?(?:\s*>\s*([^()>]*?))?\s*\)`;
const CHOICE_SUFFIX_RE = new RegExp(String.raw`(?:^|\s)${CHOICE_MARKER_SRC}$`);

export function makeChoice(countStr, effect, dest, rest) {
	dest = dest?.trim() || null;
	rest = rest?.trim() || null;
	const open = countStr === '*' || (!countStr && dest);
	const count = open ? Infinity : countStr ? Math.max(1, +countStr) : 1;
	const choice = rest ? { count, dest, rest } : { count, dest };
	// "*" takes every option on its own, without a click (see autoResolve).
	if (countStr === '*') choice.auto = true;
	// "[Level Up]": what picking an option does besides (see pickChoice).
	if (effect?.trim()) choice.effect = effect.trim();
	return choice;
}

// Split a trailing choice marker off a line or heading text. The marker must
// stand alone (start of text or after whitespace), so "\(?)" and the inline
// form "[a | b](?)" are left untouched.
export function splitChoiceMarker(text) {
	const m = text.match(CHOICE_SUFFIX_RE);
	if (!m) return { text, choice: null };
	return { text: text.slice(0, m.index).trimEnd(), choice: makeChoice(m[1], m[2], m[3], m[4]) };
}

export function formatChoiceMarker({ count, dest, rest, auto, effect }) {
	const finite = Number.isFinite(count);
	const e = effect ? `[${effect}]` : '';
	const n = `${finite ? count : auto || !dest ? '*' : ''}${e}`;
	if (rest) return `(?${n}>${dest ?? ''}>${rest})`;
	if (dest) return `(?${n}>${dest})`;
	if (!finite) return `(?*${e})`;
	return `(?${count > 1 ? count : ''}${e})`;
}

// "### Elixir of Life (>Simple Brews)" — see the top of this file.
const MOVE_TO_RE = /(?:^|\s)\(>\s*([^()>]*?)\s*\)$/;

// Sections that break on every newline without needing the trailing spaces.
const AUTO_BREAK_RE = /^(?:gear|items|inventory|bonds)$/i;

export function parseHeading(line) {
	const m = line.match(/^(#{1,6})\s+(.*)$/);
	if (!m) return null;
	const level = m[1].length;
	let rest = m[2];
	// Spaces after the last marker count too ("## Gear ::  ").
	let breaks = / {2,}$/.test(rest);
	let collapsed = false;
	let glow = false;
	if (level === 2 && /::\s*$/.test(rest)) {
		collapsed = true;
		rest = rest.replace(/::\s*$/, '');
	} else if (level === 3 && /\s###\s*$/.test(rest)) {
		glow = true;
		rest = rest.replace(/###\s*$/, '');
	}
	if (/ {2,}$/.test(rest)) breaks = true;
	// "## Spell Options :: Wizard Spells": the section's options come from
	// that page (see spellSources.js).
	let source = null;
	const src = level === 2 && rest.match(/^(.*?)\s+::\s+(\S.*?)\s*$/);
	if (src) {
		source = src[2];
		rest = src[1];
	}
	let { text, choice } = splitChoiceMarker(rest.trim());
	let moveTo = null;
	const mt = !choice && text.match(MOVE_TO_RE);
	if (mt) {
		moveTo = mt[1];
		text = text.slice(0, mt.index).trimEnd();
	}
	return { level, text, choice, moveTo, breaks, collapsed, glow, source };
}

export function formatHeading(h) {
	let out = `${'#'.repeat(h.level)} ${h.text}`;
	if (h.choice) out += ` ${formatChoiceMarker(h.choice)}`;
	else if (h.moveTo != null) out += ` (>${h.moveTo})`;
	if (h.source && h.level === 2) out += ` :: ${h.source}`;
	if (h.breaks) out += '  ';
	const pad = h.breaks ? '' : ' ';
	if (h.collapsed && h.level === 2) out += `${pad}::`;
	else if (h.glow && h.level === 3) out += `${pad}###`;
	return out;
}

// Whether the section under this heading renders every newline as a break.
export function headingBreaks(h, autoBreak = true) {
	return h.breaks || (autoBreak && AUTO_BREAK_RE.test(h.text));
}
