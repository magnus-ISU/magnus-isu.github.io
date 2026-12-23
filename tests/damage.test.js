// What moves do to the header's damage (DAMAGE_RE in choices.js, damage.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { autoResolve, parseChoices, pickChoice } from '../src/lib/dw/choices.js';
import { applyDamage, applyHeaderDamage, applyHeaderLoad, damageRolls } from '../src/lib/dw/damage.js';
import { classMoves, insertAfterMove } from '../src/lib/dw/levelUp.js';
import { renderMarkdown } from '../src/lib/dw/renderMarkdown.js';
import { buildCharacterSheet } from '../src/lib/dw/sheetBuilder.js';

const read = (f) => readFileSync(new URL(`../src/lib/dw/homebrew/classes/${f}`, import.meta.url), 'utf8');
const damageOf = (sheet) => sheet.split('\n')[1].match(/Damage ([^,]*)/)[1];

test('the damage die steps, and the other rolls are added beside it', () => {
	const up = { sign: '+', step: true, value: '' };
	const down = { sign: '-', step: true, value: '' };
	assert.equal(applyDamage('d4', [up]), 'd6');
	assert.equal(applyDamage('d10+d4;2d4', [up, up]), 'd20+d4;2d4');
	assert.equal(applyDamage('d6', [down, down]), 'd4');
	// "+d4": the damage die plus that, as a roll of its own.
	assert.equal(applyDamage('d10', [{ sign: '+', value: '+1d4' }]), 'd10;+d4');
	// Rolled with the damage die as it is then.
	assert.deepEqual(damageRolls('d8;+d4;2d4'), ['d8', 'd8+d4', '2d4']);
	assert.equal(applyDamage('d10', [{ sign: '+', value: '1d8' }]), 'd10;d8');
	assert.equal(applyDamage('d10;d8', [{ sign: '-', value: '1d8' }]), 'd10');
	// The damage roll itself is never taken away.
	assert.equal(applyDamage('d8', [{ sign: '-', value: 'd8' }]), 'd8');
});

test('a starting move with a roll of its own puts it in the header', () => {
	assert.equal(damageOf(buildCharacterSheet(read('Paladin.md'), '')), 'd10;d8');
	// Taken: its line is gone. The moves not taken yet keep theirs.
	assert.ok(!buildCharacterSheet(read('Paladin.md'), '').includes('(?damage+) 1d8'));
});

test('taking a move that increases the damage die increases it', () => {
	const sheet = buildCharacterSheet(read('Fighter.md'), '').split('\n');
	let header = sheet.slice(0, 4);
	const body = sheet.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) => body[x.prompt].startsWith('## Advanced Moves'));
	const k = g.options.findIndex((o) => body[o.start] === '### Merciless');
	const effects = [];
	const next = autoResolve(pickChoice(body, g.id, k, {}), effects);
	header = applyHeaderDamage(header, effects);
	assert.match(header[1], /Damage d10;\+d4,/);
	const count = (ls) => ls.filter((l) => l.startsWith('(?damage')).length;
	assert.equal(count(next), count(body) - 1);
});

// As the sheet's level up does it: the move picked, then the multiclass
// move it brings, after it (see commitPick).
function levelUp(sheet, section, move, extra) {
	let header = sheet.slice(0, 4);
	const body = sheet.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) => body[x.prompt].startsWith(`## ${section}`));
	const k = g.options.findIndex((o) => body[o.start] === `### ${move}`);
	const effects = [];
	let next = autoResolve(pickChoice(body, g.id, k, {}), effects);
	next = autoResolve(insertAfterMove(next, move, extra.lines), effects);
	header = applyHeaderDamage(header, effects);
	return [...header, ...next];
}

test('a princess who fights: her die goes up, and each fighter move adds a roll', () => {
	const fighter = classMoves(read('Fighter.md'));
	const merciless = fighter.find((m) => m.name === 'Merciless');
	const bloodthirsty = fighter.find((m) => m.name === 'Bloodthirsty');
	let sheet = buildCharacterSheet(read('Princess.md'), '').split('\n');
	assert.equal(damageOf(sheet.join('\n')), 'd4');
	sheet = levelUp(sheet, 'Advanced Moves', 'Warrior Princess', merciless);
	assert.equal(damageOf(sheet.join('\n')), 'd6;+d4');
	sheet = levelUp(sheet, 'Mastery Moves', 'Battle Princess', bloodthirsty);
	assert.equal(damageOf(sheet.join('\n')), 'd8;+d4;+d8');
});

test('…and from a warring kingdom, a die bigger again', () => {
	const fighter = classMoves(read('Fighter.md'));
	let sheet = buildCharacterSheet(read('Princess.md'), '').split('\n');
	sheet = levelUp(sheet, 'Background', 'A Warring Kingdom', { lines: [] });
	sheet = levelUp(sheet, 'Advanced Moves', 'Warrior Princess', fighter.find((m) => m.name === 'Merciless'));
	sheet = levelUp(sheet, 'Mastery Moves', 'Battle Princess', fighter.find((m) => m.name === 'Bloodthirsty'));
	assert.equal(damageOf(sheet.join('\n')), 'd10;+d4;+d8');
});

test('a roll there already is not added again', () => {
	// A d4 beside a d4 damage die; "1d6" is written "d6".
	assert.equal(applyDamage('d4', [{ sign: '+', value: '1d4' }]), 'd4');
	assert.equal(applyDamage('d4;+d4', [{ sign: '+', value: '+d4' }, { sign: '+', value: '1d6' }]), 'd4;+d4;d6');
	assert.equal(applyDamage('d4;+d4', [{ sign: '+', value: 'd4+d4' }]), 'd4;+d4');
});

test('a brew in a list carries its roll, unseen', () => {
	const sheet = buildCharacterSheet(read('Alchemist.md'), '');
	// Its simple brews: a 1d6 heal and 1d8 black powder.
	assert.equal(damageOf(sheet), 'd4;d6;d8');
	assert.ok(!/\(\?damage/.test(renderMarkdown(read('Alchemist.md'))));
});

test('taking a move that increases Load increases the Base Load, and only that', () => {
	const sheet = buildCharacterSheet(read('Arcane_Duelist.md'), '').split('\n');
	const body = sheet.slice(4);
	const g = [...parseChoices(body).groups.values()].find((x) => body[x.prompt].startsWith('## Advanced Moves'));
	const k = g.options.findIndex((o) => body[o.start] === '### Full Plate and Packing Steel');
	const effects = [];
	const next = autoResolve(pickChoice(body, g.id, k, {}), effects);
	const before = sheet.slice(0, 4);
	const after = applyHeaderLoad(applyHeaderDamage(before, effects), effects);
	const base = (h) => +h[1].match(/Base Load (\d+)/)[1];
	assert.equal(base(after), base(before) + 2);
	assert.equal(after[1].replace(/Base Load \d+/, ''), before[1].replace(/Base Load \d+/, ''));
	assert.ok(!next.includes('(?load+2)'));
	assert.ok(!renderMarkdown('Increase your Load by 2.\n(?load+2)').includes('?load'));
});
