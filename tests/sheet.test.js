// Building a character sheet from a class (and its spell list).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { autoResolve, parseChoices, pickChoice } from '../src/lib/dw/choices.js';
import { parseHeading } from '../src/lib/dw/headings.js';
import { renderMarkdown } from '../src/lib/dw/renderMarkdown.js';
import { buildCharacterSheet } from '../src/lib/dw/sheetBuilder.js';
import { expandSpellSources, sourceFile } from '../src/lib/dw/spellSources.js';

const read = (path) => readFileSync(new URL(`../src/lib/dw/${path}`, import.meta.url), 'utf8');
const getPage = (source) => read(`homebrew/${sourceFile(source)}.md`);
// A stored sheet's body as shown: "## … :: Page" sections filled in.
const expand = (body) => expandSpellSources(body, getPage);
const shown = (text) => {
	const lines = text.split('\n');
	return [...lines.slice(0, 4), ...expand(lines.slice(4)).lines].join('\n');
};
// Pick option `index` of the choice going to `dest`, as the sheet does: on the
// shown body, then compacted back to stored text.
function pickInto(text, dest, index) {
	const lines = text.split('\n');
	const ex = expand(lines.slice(4));
	const group = [...parseChoices(ex.lines).groups.values()].find(
		(g) =>
			g.choice.dest === dest &&
			(typeof index === 'number' || g.options.some((o) => index(ex.lines[o.start]))),
	);
	const i =
		typeof index === 'number' ? index : group.options.findIndex((o) => index(ex.lines[o.start]));
	return [...lines.slice(0, 4), ...ex.compact(pickChoice(ex.lines, group.id, i))].join('\n');
}
const sheet = (cls, spells, { spells: spellOpts, ...opts } = {}) =>
	buildCharacterSheet(read(cls), '/art.jpg', {
		spells: spells ? { raw: read(spells), ...spellOpts } : null,
		getPage,
		...opts,
	});

// The h2 sections of a sheet, in order, as { name: lines }.
function sections(text) {
	const out = new Map();
	let cur = null;
	for (const line of text.split('\n').slice(4)) {
		const h = parseHeading(line);
		if (h?.level === 2) out.set(h.text, (cur = [line]));
		else cur?.push(line);
	}
	return out;
}

const spellNames = (lines) =>
	lines
		.filter((l) => l.startsWith('### '))
		.map((l) => parseHeading(l).text.replace(/\s*<span.*$/, ''));

test('the class title is a collapsible h2 and the credit is left off', () => {
	const text = sheet('homebrew/classes/Fighter.md');
	const lines = text.split('\n');
	assert.equal(lines[0], 'The Fighter, Fighter 1');
	assert.equal(lines[4], '## The Fighter ::');
	assert.ok(!lines.some((l) => /^#\s/.test(l)), 'no h1 left');
	const s = sections(text);
	assert.deepEqual(
		[...s.keys()],
		[
			'The Fighter',
			'Gear',
			'Starting Moves',
			'Background',
			'Stats',
			'Advanced Moves',
			'Mastery Moves',
		],
	);
	// The credit is for the class page: on a sheet it would travel with the
	// last mastery move when that is picked.
	assert.ok(!/playbook by/i.test(text));
});

test('a class without spells gets no spell sections', () => {
	const s = sections(sheet('homebrew/classes/Fighter.md'));
	assert.ok(!s.has('Spells') && !s.has('Spell Options'));
});

test('the wizard starts with cantrips, the other spells as options, and a 2d4 damage button', () => {
	const text = sheet('homebrew/classes/Living_Magus.md', null, { extraDamage: '2d4' });
	assert.match(text.split('\n')[1], /Damage d4;2d4,/);
	// Stored: just the heading and the class's own intro, no spells.
	const stored = sections(text).get('Spell Options');
	assert.equal(stored[0], '## Spell Options (?>Spells) :: Wizard Spells ::');
	assert.match(stored[1], /^You start out with the cantrips/);
	assert.deepEqual(spellNames(stored), []);
	const s = sections(shown(text));
	assert.deepEqual(
		[...s.keys()],
		[
			'The Wizard',
			'Gear',
			'Starting Moves',
			'Background',
			'Stats',
			'Advanced Moves',
			'Mastery Moves',
			'Spells',
			'Spell Options',
		],
	);
	assert.deepEqual(spellNames(s.get('Spells')), [
		'Unseen Servant',
		'Prestidigitation',
		'Light',
		'Magic Missiles',
	]);
	assert.equal(s.get('Spell Options')[0], '## Spell Options (?>Spells) :: Wizard Spells ::');
	const options = spellNames(s.get('Spell Options'));
	assert.ok(options.includes('Fireball') && options.includes('Alarm'));
	assert.ok(!options.includes('Light'));
	// Every spell on the spell page is in one section or the other. The rules
	// notes after the closing rule (Concentration) are not spells.
	const all = read('homebrew/spells/Wizard_Spells.md')
		.split('\n---\n')[0]
		.split('\n')
		.filter((l) => l.startsWith('### '));
	assert.equal(options.length + 4, all.length);
});

test('picking a spell option moves it into Spells', () => {
	const text = sheet('homebrew/classes/Living_Magus.md');
	const after = pickInto(text, 'Spells', (l) => l.startsWith('### Fireball'));
	// Stored: Fireball in Spells, Spell Options back to its heading and intro.
	const stored = sections(after);
	assert.equal(spellNames(stored.get('Spells')).at(-1), 'Fireball');
	assert.deepEqual(stored.get('Spell Options'), sections(text).get('Spell Options'));
	// Shown: no longer offered.
	const s = sections(shown(after));
	assert.ok(!spellNames(s.get('Spell Options')).includes('Fireball'));
	assert.equal(s.get('Spell Options')[0], '## Spell Options (?>Spells) :: Wizard Spells ::');
});

test('the cleric has Miracles: rotes to start with, tagged with where they came from', () => {
	const text = sheet('homebrew/classes/Cleric.md');
	const cleric = sections(shown(text));
	assert.ok(!cleric.has('Spells'));
	assert.deepEqual(spellNames(cleric.get('Miracles')), ['Light', 'Sanctify', 'Guidance']);
	assert.ok(cleric.get('Miracles').includes('### Light <span style="float:right">Rote</span>'));
	const options = cleric.get('Spell Options');
	// Not collapsed: the cleric picks four from it right away.
	assert.equal(options[0], '## Spell Options (?>Miracles) :: Cleric Miracles');
	assert.ok(!spellNames(options).includes('Light'));
	assert.ok(options.includes('### Bless <span style="float:right">Level 1</span>'));
	assert.ok(options.includes('### Heal <span style="float:right">Level 7</span>'));
});

test('the druid has an empty, collapsed Bindings; the whispers are options', () => {
	const text = sheet('homebrew/classes/Druidess.md');
	const druid = sections(shown(text));
	assert.deepEqual(spellNames(druid.get('Bindings')), []);
	assert.equal(druid.get('Bindings')[0], '## Bindings ::');
	const options = druid.get('Spell Options');
	assert.equal(options[0], '## Spell Options (?>Bindings) :: Druid Bindings ::');
	assert.equal(spellNames(options)[0], 'Calming Aura');
	assert.ok(spellNames(options).includes('Cure Wounds'));
	// The move it points at exists.
	assert.ok(druid.get('Advanced Moves').includes('### God Amidst The Wastes'));

	// Picking one puts it in Bindings.
	const after = sections(pickInto(text, 'Bindings', 0));
	assert.deepEqual(spellNames(after.get('Bindings')), ['Calming Aura']);
});

test("a class's page shows one list of spell options, cantrips and all", () => {
	const lines = read('homebrew/classes/Living_Magus.md').split('\n');
	const page = expandSpellSources(lines, getPage, { pick: false, collapsed: true, known: false });
	const s = sections(['', '', '', '', ...page.lines].join('\n'));
	assert.ok(!s.has('Spells'));
	assert.equal(spellNames(s.get('Spell Options'))[0], 'Unseen Servant');
	assert.doesNotMatch(renderMarkdown(page.lines.join('\n')), /\(\?\*&gt;\)|\(\?\*>\)/);
});

test('picking a background can add a list of spell options to the end', () => {
	const cases = [
		[
			'homebrew/classes/Cleric.md',
			'Arcane Devotee',
			'## Wizard Spells (?>Miracles) :: Wizard Spells ::',
		],
		[
			'homebrew/classes/Cleric.md',
			'Sworn to Nature',
			'## Druid Bindings (?>Miracles) :: Druid Bindings ::',
		],
		[
			'homebrew/classes/Living_Magus.md',
			'Acolyte',
			'## Cleric Miracles (?>Spells) :: Cleric Miracles ::',
		],
	];
	for (const [cls, bg, heading] of cases) {
		const text = sheet(cls);
		assert.ok(!text.split('\n').includes(heading));
		const body = text.split('\n').slice(4);
		const g = [...parseChoices(body).groups.values()].find((x) =>
			/^background$/i.test(parseHeading(body[x.prompt])?.text ?? ''),
		);
		const at = g.options.findIndex((o) => body[o.start] === `### ${bg}`);
		const picked = autoResolve(pickChoice(body, g.id, at));
		assert.equal(picked.filter((l) => l.trim()).at(-1), heading, bg);
		assert.ok(!picked.some((l) => /^\(\?\*>/.test(l)));
	}
});

test('a picked spell of a new level gets a rule before it, one of the same level does not', () => {
	let text = sheet('homebrew/classes/Living_Magus.md');
	text = pickInto(text, 'Spells', (l) => l.startsWith('### Alarm'));
	text = pickInto(text, 'Spells', (l) => l.startsWith('### Charm Person'));
	text = pickInto(text, 'Spells', (l) => l.startsWith('### Fireball'));
	const spells = sections(text).get('Spells');
	const order = spells
		.filter((l) => l === '---' || l.startsWith('### '))
		.map((l) => (l === '---' ? '---' : parseHeading(l).text.replace(/\s*<span.*$/, '')));
	assert.deepEqual(order.slice(-6), [
		'Magic Missiles',
		'---',
		'Alarm',
		'Charm Person',
		'---',
		'Fireball',
	]);
});

const spellOrder = (lines) =>
	lines
		.filter((l) => l === '---' || l.startsWith('### '))
		.map((l) => (l === '---' ? '---' : parseHeading(l).text.replace(/\s*<span.*$/, '')));

test('a pick of a lower level goes in among its level, not at the end', () => {
	let text = sheet('homebrew/classes/Living_Magus.md');
	for (const name of ['Splinter', 'Contact Spirit', 'Weightlessness', 'Detect Magic'])
		text = pickInto(text, 'Spells', (l) => l.startsWith(`### ${name}`));
	const order = spellOrder(sections(text).get('Spells'));
	assert.deepEqual(order.slice(order.indexOf('Splinter') - 1), [
		'---',
		'Splinter',
		'Contact Spirit',
		'Detect Magic',
		'---',
		'Weightlessness',
	]);
});

test("a cleric's rotes stay together when a wizard spell is picked", () => {
	let text = sheet('homebrew/classes/Cleric.md');
	text = text.replace(
		'## Spell Options (?>Miracles)',
		'## Wizard Spell Options (?>Miracles) :: Wizard Spells\n\n## Spell Options (?>Miracles)',
	);
	text = pickInto(text, 'Miracles', (l) => l.startsWith('### Alarm'));
	const order = spellOrder(sections(text).get('Miracles'));
	assert.equal(order.indexOf('---'), order.indexOf('Alarm') - 1);
	assert.equal(order.filter((l) => l === '---').length, 1);
});

test("a cleric's cantrips and whispers go before level 1, each its own group, in the order added", () => {
	let text = sheet('homebrew/classes/Cleric.md');
	text = text.replace(
		'## Spell Options (?>Miracles)',
		'## Wizard Spells (?>Miracles) :: Wizard Spells\n\n## Druid Bindings (?>Miracles) :: Druid Bindings\n\n## Spell Options (?>Miracles)',
	);
	text = pickInto(text, 'Miracles', (l) => l.startsWith('### Alarm'));
	text = pickInto(text, 'Miracles', (l) => l.startsWith('### Calming Aura'));
	text = pickInto(text, 'Miracles', (l) => l.startsWith('### Unseen Servant'));
	const order = spellOrder(sections(text).get('Miracles'));
	const tail = order.slice(order.indexOf('Calming Aura') - 1);
	assert.deepEqual(tail, ['---', 'Calming Aura', '---', 'Unseen Servant', '---', 'Alarm']);
});

test('a spell heading that is not an option can glow; options cannot', () => {
	const html = renderMarkdown(
		shown(sheet('homebrew/classes/Living_Magus.md')).split('\n').slice(4).join('\n'),
		{
			choiceScope: 'c0',
		},
	);
	assert.match(html, /<h3[^>]*data-hl="\d+"[^>]*>Light/);
	assert.doesNotMatch(html, /<h3[^>]*choice-opt[^>]*data-hl=/);
	assert.doesNotMatch(html, /<h3[^>]*data-hl=[^>]*choice-opt/);
});

test('the paladin gets a collapsed, empty list of Miracles with Divine Favor', () => {
	const before = sheet('homebrew/classes/Paladin.md');
	assert.ok(!sections(before).has('Miracles'));
	assert.ok(!sections(before).has('Spell Options'));
	const taken = pickInto(before, 'Starting Moves', (l) => l === '### Divine Favor').split('\n');
	const text = [...taken.slice(0, 4), ...autoResolve(taken.slice(4))].join('\n');
	const paladin = sections(shown(text));
	assert.deepEqual(
		paladin.get('Miracles').filter((l) => l.trim()),
		['## Miracles ::'],
	);
	const options = paladin.get('Spell Options');
	assert.equal(options[0], '## Spell Options (?>Miracles) :: Cleric Miracles ::');
	assert.deepEqual(spellNames(options).slice(0, 4), [
		'Light',
		'Sanctify',
		'Guidance',
		'Cure Wounds',
	]);
	assert.ok(paladin.get('Starting Moves').includes('### Divine Favor'));
	assert.ok(!/playbook by/i.test(text));
	// A pick still finds the collapsed section.
	const after = sections(pickInto(text, 'Miracles', 0));
	assert.deepEqual(spellNames(after.get('Miracles')), ['Light']);
	assert.equal(after.get('Miracles')[0], '## Miracles ::');
});

test('the arcane duelist learns techniques into Student of the Blade', () => {
	let body = sheet('homebrew/classes/Arcane_Duelist.md').split('\n').slice(4);
	const learn = (name) => {
		const g = [...parseChoices(body).groups.values()].find(
			(x) => x.choice.dest === 'Student of the Blade',
		);
		const at = g.options.findIndex((o) => body[o.start].startsWith(`- **${name}**`));
		assert.notEqual(at, -1, name);
		body = pickChoice(body, g.id, at);
	};
	learn('Freezing');
	learn('Burning');
	const from = body.indexOf('### Student of the Blade');
	const to = body.indexOf('### Arcane Bladework');
	const move = body.slice(from, to).filter((l) => l.trim());
	// After the description, as a list, in the order learned.
	assert.match(move.at(-3), /^When you \*\*focus through a practiced kata\*\*/);
	assert.match(move.at(-2), /^- \*\*Freezing\*\* /);
	assert.match(move.at(-1), /^- \*\*Burning\*\* /);
	// The others stay on offer, and the credit is not one of them.
	const rest = body.slice(body.indexOf('## Techniques (?>Student of the Blade)'));
	assert.ok(rest.length > 1);
	assert.ok(rest.some((l) => l.startsWith('- **Quicksilver**')));
	assert.ok(!rest.some((l) => /Freezing|Burning|playbook by/.test(l)));
});

test('spell options are set out level by level', () => {
	const text = sheet('homebrew/classes/Living_Magus.md');
	const options = sections(shown(text)).get('Spell Options');
	const levels = [[]];
	for (const l of options.slice(1)) {
		if (l === '---') levels.push([]);
		else if (l.startsWith('### ')) levels.at(-1).push(l.match(/(\d+)<\/span>$/)?.[1]);
	}
	assert.ok(levels.length > 3);
	for (const level of levels) {
		assert.ok(level.length > 0);
		assert.equal(new Set(level).size, 1, `one level per group: ${level}`);
	}
	// The spells known to begin with are one group and need no rule.
	assert.ok(!sections(text).get('Spells').includes('---'));
});

test('an SRD caster works too', () => {
	const text = sheet('srd/Wizard.md', 'srd/Wizard_Spells.md', { hardWrapped: true });
	const s = sections(text);
	assert.equal(text.split('\n')[4], '## The Wizard ::');
	assert.ok(spellNames(s.get('Spells')).includes('Light Cantrip'));
	assert.ok(s.get('Spell Options').some((l) => l.startsWith('### Magic Missile Level 1')));
	assert.equal([...s.keys()].at(-1), 'Spell Options');
});

test('a class starts with its own stats, and HP to match its Constitution', () => {
	const wizard = sheet('homebrew/classes/Living_Magus.md', null, {
		stats: 'STR -1, DEX 1, CON 0, INT 2, WIS 1, CHA 0',
	}).split('\n');
	assert.equal(wizard[2], 'STR -1, DEX 1, CON 0, INT 2, WIS 1, CHA 0');
	assert.match(wizard[1], /Base HP 13, .* HP 13$/); // 4 + 9, and no Constitution bonus
	const druid = sheet('homebrew/classes/Druidess.md', null, {
		stats: 'STR 1, DEX 0, CON 2, INT -1, WIS 1, CHA 0',
	}).split('\n');
	assert.match(druid[1], /Base HP 15, .* HP 21$/);
	// Without any, the generic spread.
	assert.equal(
		sheet('homebrew/classes/Fighter.md').split('\n')[2],
		'STR 2, DEX 1, CON 1, INT 0, WIS 0, CHA -1',
	);
});

test('every class in the sidebar has a stat spread of +2, +1, +1, 0, 0, -1', () => {
	// navigation.js cannot be imported outside the bundler; read its text.
	const nav = read('navigation.js');
	const classes = nav.slice(nav.indexOf("category: 'Classes'"), nav.indexOf("category: 'Spells'"));
	const entries = classes.match(/file: '[^']+',\n\s*stats: '[^']+'/g) || [];
	assert.equal(entries.length, (classes.match(/file: '/g) || []).length);
	assert.ok(entries.length >= 17);
	for (const e of entries) {
		const stats = e.match(/stats: '([^']+)'/)[1];
		assert.deepEqual(stats.match(/[A-Z]{3}/g), ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'], e);
		const values = stats
			.match(/-?\d+/g)
			.map(Number)
			.sort((a, b) => a - b);
		assert.deepEqual(values, [-1, 0, 0, 1, 1, 2], e);
	}
});

test("the wizard's spellbook weighs 1", () => {
	assert.match(sheet('homebrew/classes/Living_Magus.md'), /^\[1 Weight\] Your Spellbook$/m);
});

test('the alchemist learns brews into the Book of Brews, from mastery moves and backgrounds too', () => {
	let body = sheet('homebrew/classes/Alchemist.md').split('\n').slice(4);
	const pick = (start) => {
		for (const g of parseChoices(body).groups.values()) {
			const at = g.options?.findIndex((o) => body[o.start].startsWith(start)) ?? -1;
			if (at !== -1) return void (body = pickChoice(body, g.id, at));
		}
		assert.fail(start);
	};
	pick('### Hedge Brewer');
	pick('- **Hedge Remedy**');
	pick('### Elixir of Life');
	pick('- **Firebreath**');
	const from = body.indexOf('### Book of Brews');
	const to = body.findIndex((l, i) => i > from && l.startsWith('#'));
	const learned = body.slice(from, to).filter((l) => l.startsWith('- **'));
	assert.deepEqual(
		learned.map((l) => l.match(/\*\*(.+?)\*\*/)[1]),
		['Lesser Healing Potion', 'Black Powder', 'Hedge Remedy', 'Elixir of Life', 'Firebreath'],
	);
	// The mastery move's heading does not come along, or stay behind.
	assert.ok(!body.some((l) => l.startsWith('### Elixir of Life')));
	assert.ok(body.some((l) => l.startsWith('### Universal Solvent (>Book of Brews)')));
});

test("the alchemist's other backgrounds, but not Construct, become advanced moves", () => {
	let body = sheet('homebrew/classes/Alchemist.md').split('\n').slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) =>
		x.options?.some((o) => body[o.start].startsWith('### College Arcanist')),
	);
	const at = g.options.findIndex((o) => body[o.start].startsWith('### College Arcanist'));
	body = pickChoice(body, g.id, at);
	const adv = body.slice(body.findIndex((l) => l.startsWith('## Advanced Moves')));
	assert.ok(adv.includes('### Hedge Brewer'));
	assert.ok(adv.includes('### Natural Philosopher'));
	assert.ok(!body.some((l) => l.startsWith('### Construct')));
	assert.ok(!body.some((l) => l.includes('(>)')));
});

test('a brew and its indented effect line are picked together', () => {
	let body = sheet('homebrew/classes/Alchemist.md').split('\n').slice(4);
	const g = [...parseChoices(body).groups.values()].find(
		(x) => x.choice.dest === 'Book of Brews' && x.heading,
	);
	const at = g.options.findIndex((o) => body[o.start].startsWith('- **Stink Bomb**'));
	assert.equal(g.options[at].end - g.options[at].start, 2);
	body = pickChoice(body, g.id, at);
	const i = body.findIndex((l) => l.startsWith('- **Stink Bomb**'));
	assert.match(body[i + 1], /^ {2}When you break it open/);
	assert.equal(body.filter((l) => l.includes('break it open')).length, 1);
});

test("an elf wizard's Detect Magic joins the cantrips, even after a level 1 pick", () => {
	let text = pickInto(sheet('homebrew/classes/Living_Magus.md'), 'Spells', (l) =>
		l.startsWith('### Alarm'),
	);
	const lines = text.split('\n');
	const body = lines.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) =>
		/^background$/i.test(parseHeading(body[x.prompt])?.text ?? ''),
	);
	const at = g.options.findIndex((o) => body[o.start] === '### Elf');
	text = [...lines.slice(0, 4), ...autoResolve(pickChoice(body, g.id, at))].join('\n');
	const spells = sections(text).get('Spells');
	const order = spellOrder(spells);
	assert.deepEqual(order.slice(order.indexOf('Detect Magic') - 1), [
		'Magic Missiles',
		'Detect Magic',
		'---',
		'Alarm',
	]);
	assert.ok(spells.some((l) => l.startsWith('One of your senses is briefly attuned')));
	assert.ok(!text.includes('(?*>'));
	// No longer on offer as a level 1 spell.
	assert.ok(!spellNames(sections(shown(text)).get('Spell Options')).includes('Detect Magic'));
});

test("a dwarf cleric's Words of Stone joins the rotes", () => {
	const lines = sheet('homebrew/classes/Cleric.md').split('\n');
	const body = lines.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) =>
		/^background$/i.test(parseHeading(body[x.prompt])?.text ?? ''),
	);
	const at = g.options.findIndex((o) => body[o.start] === '### Dwarf');
	const text = [...lines.slice(0, 4), ...autoResolve(pickChoice(body, g.id, at))].join('\n');
	const order = spellOrder(sections(text).get('Miracles'));
	assert.equal(order.at(-1), 'Words of Stone');
	assert.ok(!order.includes('---'));
});
