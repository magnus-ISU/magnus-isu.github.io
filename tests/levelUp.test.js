// Levelling up (see levelUp.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { autoResolve, parseChoices, pickChoice } from '../src/lib/dw/choices.js';
import {
	classMoves,
	expCost,
	insertAfterMove,
	levelUpHeader,
	multiclassOptions,
	parseMulticlass,
	raisesStat,
	statCap,
} from '../src/lib/dw/levelUp.js';
import { buildCharacterSheet } from '../src/lib/dw/sheetBuilder.js';

const read = (path) => readFileSync(new URL(`../src/lib/dw/${path}`, import.meta.url), 'utf8');
const CLASSES = ['Fighter', 'Wizard', 'Thief', 'Bard', 'Ranger', 'Paladin', 'Princess', 'Druid'];

const header = [
	'Gwen, Fighter 3',
	'EXP 12, Base HP 10, Armor 0, Damage d10, Base Load 12, HP 7',
	'STR 2, DEX 1, CON 1, INT -1, WIS 0, CHA 0',
	'/art.jpg',
];

test('levelling up costs level + 7 and raises a stat at even levels', () => {
	assert.equal(expCost(4), 10);
	assert.ok(raisesStat(4) && !raisesStat(3));
	assert.equal(statCap(2), 2);
	assert.equal(statCap(4), 3);
});

test('the header gains a level, spends EXP, and raises the stat', () => {
	const out = levelUpHeader(header, { spendExp: true, stat: 'CON' });
	assert.equal(out[0], 'Gwen, Fighter 4');
	// CON heals 3 too: max HP rises with CON by itself.
	assert.equal(out[1], 'EXP 2, Base HP 10, Armor 0, Damage d10, Base Load 12, HP 10');
	assert.equal(out[2], 'STR 2, DEX 1, CON 2, INT -1, WIS 0, CHA 0');
	const kept = levelUpHeader(header, { spendExp: false, stat: 'INT' });
	assert.equal(kept[1], header[1]);
	assert.equal(kept[2], 'STR 2, DEX 1, CON 1, INT 0, WIS 0, CHA 0');
	assert.deepEqual(levelUpHeader(header, { spendExp: false, stat: null }).slice(1), header.slice(1));
});

test('multiclass moves are recognised, with the classes they draw from', () => {
	assert.deepEqual(parseMulticlass('Get one move from another class. Treat your level as 2 lower.', CLASSES), {
		classes: null,
		lower: 2,
	});
	assert.deepEqual(
		parseMulticlass('Take a non-multiclass move from the fighter, bard or thief class list.', CLASSES),
		{ classes: ['Fighter', 'Thief', 'Bard'], lower: 0 },
	);
	// Gaining named moves is not a multiclass move.
	assert.equal(
		parseMulticlass('Gain the **Vessel of Power** and **Work Miracles** moves from the Cleric.', CLASSES),
		null,
	);
	assert.equal(parseMulticlass('Take the Druid move **God Amidst the Wastes**.', CLASSES), null);
});

test('a multiclass pick offers no multiclass moves, and mastery only from level 6', () => {
	const moves = classMoves(read('homebrew/classes/Fighter.md'));
	assert.ok(moves.some((m) => m.tier === 'starting' && m.name === 'Signature Weapon'));
	const at4 = multiclassOptions(moves, 4, 2, CLASSES);
	assert.ok(!at4.some((m) => /multiclass/i.test(m.name)));
	assert.ok(at4.some((m) => m.tier === 'advanced'));
	assert.ok(!at4.some((m) => m.tier === 'mastery'));
	assert.ok(multiclassOptions(moves, 8, 2, CLASSES).some((m) => m.tier === 'mastery'));
	// Two levels lower at level 3 is level 1: starting moves only.
	assert.ok(multiclassOptions(moves, 3, 2, CLASSES).every((m) => m.tier === 'starting'));
});

test('a multiclass move and its pick go in together, after the move', () => {
	let body = buildCharacterSheet(read('homebrew/classes/Fighter.md'), '/art.jpg').split('\n').slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) => body[x.prompt].startsWith('## Advanced Moves'));
	const k = g.options.findIndex((o) => body[o.start] === '### Multiclass Dabbler');
	body = autoResolve(pickChoice(body, g.id, k, {}));
	const wizard = classMoves(read('homebrew/classes/Living_Magus.md'));
	const spellblade = wizard.find((m) => m.tier === 'starting');
	body = autoResolve(insertAfterMove(body, 'Multiclass Dabbler', spellblade.lines));
	const at = body.indexOf('### Multiclass Dabbler');
	const next = body.findIndex((l, i) => i > at && l.startsWith('### '));
	assert.equal(body[next], spellblade.lines[0]);
});

test('a background that grants a mastery move takes it without levelling up', () => {
	const sheet = buildCharacterSheet(read('homebrew/classes/Living_Magus.md'), '/art.jpg').split('\n');
	let body = sheet.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) => body[x.prompt].startsWith('## Background'));
	const k = g.options.findIndex((o) => body[o.start] === '### Swordmage');
	let levelled = false;
	body = autoResolve(pickChoice(body, g.id, k, { levelUp: () => (levelled = true) }));
	assert.equal(levelled, false);
	const starting = body.indexOf(body.find((l) => l.startsWith('## Moves')));
	assert.ok(!body.some((l) => l.startsWith('## Background')), 'no Background section left');
	const at = body.indexOf('### Warrior of the Mind');
	const after = body.findIndex((l, i) => i > starting && l.startsWith('## '));
	assert.ok(at > starting && at < after, 'in Moves');
	assert.equal(body.filter((l) => l === '### Warrior of the Mind').length, 1);
});

test('levelling up to a level further on costs by that level', () => {
	const out = levelUpHeader(header, { spendExp: true, stat: null, toLevel: 5 });
	assert.equal(out[0], 'Gwen, Fighter 5');
	// Reaching 5 costs 4 + 7.
	assert.match(out[1], /^EXP 1,/);
});

test('the level can stay where it is, or go down', () => {
	assert.equal(levelUpHeader(header, { spendExp: false, stat: null, toLevel: 3 })[0], 'Gwen, Fighter 3');
	assert.equal(levelUpHeader(header, { spendExp: false, stat: null, toLevel: 1 })[0], 'Gwen, Fighter 1');
});
