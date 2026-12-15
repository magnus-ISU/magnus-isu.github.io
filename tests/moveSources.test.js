// A sheet's advanced and mastery moves, read from its class's page (see
// linkMoveSections and expandSpellSources in spellSources.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildCharacterSheet } from '../src/lib/dw/sheetBuilder.js';
import { expandSpellSources } from '../src/lib/dw/spellSources.js';

const read = (path) =>
	readFileSync(new URL(`../src/lib/dw/homebrew/${path}`, import.meta.url), 'utf8');
const getPage = (source) => {
	try {
		return read(`classes/${source.replace(/\s+/g, '_')}.md`);
	} catch {
		return null;
	}
};
const build = (cls) =>
	buildCharacterSheet(read(`classes/${cls.replace(/\s+/g, '_')}.md`), '', {
		getPage,
		moveSource: cls,
	})
		.split('\n')
		.slice(4);
const count = (text, line) => text.split('\n').filter((l) => l === line).length;
const shown = (body) => expandSpellSources(body.slice(), getPage).lines.join('\n');

test('a new sheet stores only the headings of its advanced and mastery moves', () => {
	const body = build('Dashing Hero');
	assert.ok(body.includes('## Advanced Moves (?[Level Up]>Moves) :: Dashing Hero ::'));
	assert.ok(body.includes('## Mastery Moves (?[Level Up]>Moves) :: Dashing Hero ::'));
	assert.ok(!body.includes('### Draw Your Blade'));
	assert.ok(!body.includes('### Brave Sir Robin'));
	// Shown, they're read from the class's page.
	assert.ok(shown(body).includes('### Draw Your Blade'));
	assert.ok(shown(body).includes('### Brave Sir Robin'));
});

test('every homebrew class links both sections', () => {
	for (const cls of ['Fighter', 'Princess', 'Alchemist', 'Dog', 'Cleric', 'Arcane Duelist']) {
		const body = build(cls).join('\n');
		assert.match(body, new RegExp(`## Advanced Moves .*:: ${cls} ::`), cls);
		assert.match(body, new RegExp(`## Mastery Moves .*:: ${cls} ::`), cls);
	}
});

// A move taken: under Moves, outside the options sections.
function take(body, block) {
	const at = body.findIndex((l) => /^## Moves\b/.test(l));
	return [...body.slice(0, at + 1), '', ...block, ...body.slice(at + 1)];
}

test('a move on the sheet is not offered again, even renamed', () => {
	const page = read('classes/Dashing_Hero.md').split('\n');
	const i = page.indexOf('### Brave Sir Robin');
	let body = take(build('Dashing Hero'), page.slice(i, i + 2));
	assert.equal(count(shown(body), '### Brave Sir Robin'), 1);
	body = take(build('Dashing Hero'), ['### My Minstrel', page[i + 1]]);
	assert.equal(count(shown(body), '### Brave Sir Robin'), 0);
});

test('a move that a move on the sheet replaces is not offered again', () => {
	const page = read('classes/Dashing_Hero.md').split('\n');
	const i = page.indexOf('### ...I Can Do Better');
	const body = take(build('Dashing Hero'), page.slice(i, i + 3));
	assert.ok(!shown(body).includes('### Anything You Can Do...'));
});

test('picking an option stores the pick, and only the heading stays behind', () => {
	const body = build('Dashing Hero');
	const view = expandSpellSources(body.slice(), getPage);
	const at = view.lines.indexOf('### Draw Your Blade');
	const end = view.lines.findIndex((l, j) => j > at && /^###\s/.test(l));
	// The pick, by hand: out of the options and into Moves.
	const block = view.lines.slice(at, end);
	const edited = take([...view.lines.slice(0, at), ...view.lines.slice(end)], block);
	const stored = view.compact(edited);
	assert.equal(stored.filter((l) => l === '### Draw Your Blade').length, 1);
	assert.ok(stored.includes('## Advanced Moves (?[Level Up]>Moves) :: Dashing Hero ::'));
	assert.ok(!stored.includes('### Famous'));
	assert.equal(count(shown(stored), '### Draw Your Blade'), 1);
});
