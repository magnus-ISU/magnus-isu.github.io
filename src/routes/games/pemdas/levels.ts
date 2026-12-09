import * as A from './academy';
import type { Gen } from './problems';
import * as P from './problems';
import { pick } from './problems';
import * as S from './secrets';

export type RobotType =
	| 'spider'
	| 'janitor'
	| 'trooper'
	| 'brute'
	| 'juggernaut'
	| 'toybox'
	| 'titan'
	| 'overlord';

/**
 * Robots walk at the same speed on every level; easier levels drop them in closer
 * (and with less spread) instead of making them walk faster.
 */
export const WALK = 70;

/** bosses walk the whole road in 3, 4 and 5 minutes */
const bossSpeed = (seconds: number) => WALK / seconds;

export const ROBOTS: Record<
	RobotType,
	{ speed: number; damage: number; bounty: number; size: number; boss: boolean }
> = {
	spider: { speed: 2.5, damage: 1, bounty: 1, size: 0.6, boss: false },
	janitor: { speed: 1, damage: 1, bounty: 2, size: 0.85, boss: false },
	trooper: { speed: 1, damage: 1, bounty: 10, size: 1, boss: false },
	brute: { speed: 0.85, damage: 3, bounty: 25, size: 1.2, boss: false },
	juggernaut: { speed: bossSpeed(180), damage: 99, bounty: 100, size: 1.5, boss: true },
	/** a toy chest on wheels: walks and fights like the juggernaut */
	toybox: { speed: bossSpeed(180), damage: 99, bounty: 60, size: 1.45, boss: true },
	titan: { speed: bossSpeed(240), damage: 99, bounty: 250, size: 1.75, boss: true },
	overlord: { speed: bossSpeed(300), damage: 99, bounty: 1000, size: 2.1, boss: true },
};

/** `boss`: this robot is the wave's boss even if its type isn't (it drops in last) */
export type Spawn = { type: RobotType; gen: Gen; count: number; boss?: boolean };
export type PaletteKey =
	| 'frac'
	| 'qf'
	| 'pm'
	| 'sqrt'
	| 'pi'
	| 'i'
	| 'x'
	| 'pow'
	| 'paren'
	| 'plus'
	| 'comma'
	| 'vec2'
	| 'vec3'
	| 'mat2'
	| 'mat3';
export type Wave = Spawn[];
export type LevelDef = {
	id: string;
	name: string;
	desc: string;
	/** unlocked once ANY of these is beaten (none = open from the start) */
	requires?: string[];
	/** seconds for a speed-1 robot to walk the whole road (WALK on every level) */
	walkTime: number;
	/** where regular robots drop in, 0 = far end of the road, 1 = you (default [0, 0.5]) */
	spawn?: [number, number];
	/** seconds before the next wave arrives even if this one isn't cleared */
	waveTime: number;
	crate: Gen;
	waves: Wave[];
	/** position on the level-select map, in node units */
	node: [number, number];
	/** short label on the map badge (default: the id) */
	badge?: string;
	/** neighborhood name, shown on the map; rematches use their parent's */
	district?: string;
	/** scenery theme (default: the id, or the parent's for rematches) */
	theme?: string;
	/**
	 * answers are typed as LaTeX or plain-text math (judged for value and form) instead of
	 * whole numbers; `palette` lists the template keys shown over the keypad
	 */
	latex?: { palette: PaletteKey[] };
	/** per-level bounty overrides; anything missing uses ROBOTS[type].bounty */
	bounty?: Partial<Record<RobotType, number>>;
	/** a crib sheet the Infrared Scope pins to the corner of the field (the weekday codes) */
	sheet?: string[];
	/** answers are days of the week, typed or picked from day keys that replace the keypad */
	weekdays?: boolean;
};

/**
 * Regular-robot bounties grow level by level (never decreasing for any type) so a level's
 * expected haul climbs steadily; boss bounties stay fixed in ROBOTS.
 */
const pay = (spider: number, janitor: number, trooper: number, brute: number) => ({
	spider,
	janitor,
	trooper,
	brute,
});

/** the main level whose district/scenery a level uses */
export const isRematch = (lv: LevelDef) => lv.id.includes('.');
export const themeOf = (lv: LevelDef): string =>
	lv.theme ?? (isRematch(lv) ? (lv.requires?.[0] ?? lv.id) : lv.id);

const s = (type: RobotType, gen: Gen, count = 1): Spawn => ({ type, gen, count });

type Branch = { prefix: string; district: string; theme: string };
const BRANCH: Record<string, Branch> = {
	n: { prefix: 'N', district: 'Prime Vault', theme: 'nt' },
	p: { prefix: 'P', district: 'Casino Strip', theme: 'casino' },
	a: { prefix: 'A', district: 'The Academy', theme: 'acad' },
	l: { prefix: 'L', district: 'Grid Works', theme: 'grid' },
	c: { prefix: 'C', district: 'Observatory', theme: 'obs' },
	d: { prefix: 'D', district: 'Tide Works', theme: 'tide' },
	v: { prefix: 'V', district: 'Wind Farm', theme: 'wind' },
};
/**
 * Academy levels: three waves built from an easy, a middle and a hard generator (plus an
 * optional boss). Fewer robots than the city, dropped in far away (typing math takes longer),
 * paying a little more the deeper the level sits.
 */
function academy(
	id: string,
	name: string,
	desc: string,
	requires: string[],
	node: [number, number],
	[easy, mid, hard]: [Gen, Gen, Gen],
	opts: { boss?: Spawn; palette?: PaletteKey[]; depth: number; waves?: Wave[] },
): LevelDef {
	const br = BRANCH[id[0]];
	const last: Wave = opts.boss
		? [opts.boss, s('trooper', mid, 2), s('brute', hard, 2)]
		: [s('trooper', mid, 2), s('brute', hard, 3)];
	return {
		id,
		name,
		desc,
		badge: `${br.prefix}${id.slice(1)}`,
		requires,
		walkTime: WALK,
		spawn: [0, 0.4],
		waveTime: opts.boss ? 90 : 75,
		crate: mid,
		node,
		district: br.district,
		theme: br.theme,
		...(opts.palette ? { latex: { palette: opts.palette } } : {}),
		bounty: pay(4, 8 + opts.depth, 34 + 2 * opts.depth, 44 + 2 * opts.depth),
		waves: opts.waves ?? [
			[s('janitor', easy, 4)],
			[s('janitor', easy, 2), s('trooper', mid, 3)],
			last,
		],
	};
}

/**
 * What each Toy Town level pays per robot. A full clear comes to (before multi-kill bonuses):
 * J1 $15, J2 $30 ($15 of it the boss), J3 $30, J4 $45, J5 $90 ($30 boss), J6 $75,
 * J7 $120 ($45 boss), J8 $175 ($75 boss).
 */
const JUNIOR_PAY: Record<number, Partial<Record<RobotType, number>>> = {
	1: { janitor: 1 },
	2: { janitor: 1, brute: 15 },
	3: { janitor: 2 },
	4: { janitor: 3, trooper: 3 },
	5: { janitor: 4, trooper: 5, toybox: 30 },
	6: { janitor: 5, trooper: 5 },
	7: { janitor: 5, trooper: 5, toybox: 45 },
	8: { janitor: 6, trooper: 10, juggernaut: 75 },
};
/**
 * Junior levels: three waves, paying what JUNIOR_PAY says. J1 drops robots in as close as level 1 does; each later level
 * drops them further away (more time per problem as the problems get longer).
 */
function junior(
	id: string,
	name: string,
	desc: string,
	n: number,
	waves: Wave[],
	crate?: Gen,
): LevelDef {
	return {
		id,
		name,
		desc,
		badge: id.toUpperCase(),
		requires: n > 1 ? [`j${n - 1}`] : undefined,
		walkTime: WALK,
		spawn: [0.36 - (n - 1) * 0.04, 0.68 - (n - 1) * 0.035],
		waveTime: 40 + (n - 1) * 2,
		crate: crate ?? waves[0][0].gen,
		node: [n - 6.5, -2.6],
		district: 'Toy Town',
		theme: 'toy',
		bounty: JUNIOR_PAY[n],
		waves,
	};
}

/**
 * Secrets' Citadel: Arthur Benjamin's mental-math shortcuts, off level 3. Complements unlock
 * Overshooting, which unlocks the rest. The Infrared Scope shows each shortcut's steps.
 * Full clears pay about what levels 3 to 5 do ($190 to $300).
 */
function secret(
	n: number,
	name: string,
	desc: string,
	opts: {
		node: [number, number];
		waves: Wave[];
		bounty: Partial<Record<RobotType, number>>;
		crate: Gen;
		spawn?: [number, number];
		waveTime?: number;
		sheet?: string[];
	},
): LevelDef {
	return {
		id: `s${n}`,
		name,
		desc,
		badge: `S${n}`,
		requires: [n === 1 ? '3' : n === 2 ? 's1' : [4, 6, 8].includes(n) ? `s${n - 1}` : 's2'],
		walkTime: WALK,
		spawn: opts.spawn ?? [0, 0.42],
		waveTime: opts.waveTime ?? 55,
		crate: opts.crate,
		node: opts.node,
		district: "Secrets' Citadel",
		theme: 'secret',
		bounty: opts.bounty,
		waves: opts.waves,
		...(opts.sheet ? { sheet: opts.sheet, weekdays: true } : {}),
	};
}
/** A2's keys (and A2.5's): (□)(□) for factoring, (□ ± □)/□ for the quadratic formula */
const A2_KEYS: PaletteKey[] = ['x', 'pow', 'paren', 'plus', 'pm', 'comma', 'qf', 'sqrt', 'i'];
/** A2.1 also needs plain fractions, for possible roots like ±1/3 */
const A21_KEYS: PaletteKey[] = [...A2_KEYS, 'frac'];
/** A2's three kinds of problem, for A2.1's spiders */
const A2_MIX: Gen = () => pick([A.quadRoots, A.factorMonic, A.quadFormula])();
/** the round numbers for 2-digit close-together products */
const TENS = [20, 30, 40, 50, 60, 70, 80, 90];
const HUNDREDS = [200, 300, 400, 500, 600, 700, 800, 900];

export const LEVELS: LevelDef[] = [
	{
		id: '1',
		name: 'Add & Subtract',
		desc: 'Single digits. Last wave: two-digit ± one-digit.',
		walkTime: WALK,
		spawn: [0.36, 0.68],
		waveTime: 40,
		crate: P.addSub21,
		node: [0, 0],
		district: 'Suburbs',
		bounty: pay(1, 1, 1, 1),
		waves: [
			[s('janitor', P.addSub1, 4), s('janitor', P.addTiny, 2)],
			[s('janitor', P.addSub1, 6), s('janitor', P.addTiny, 3)],
			[s('janitor', P.addSub1, 3), s('janitor', P.addSub21, 4), s('janitor', P.addTiny, 3)],
		],
	},
	{
		id: '2',
		name: 'Times & Divide',
		desc: 'Factors under 10. Last wave: up to 16.',
		requires: ['1', 'j8'],
		walkTime: WALK,
		spawn: [0.29, 0.64],
		waveTime: 40,
		crate: P.mulDiv(16),
		node: [1, 0],
		district: 'Market Row',
		bounty: pay(2, 5, 5, 5),
		waves: [
			[s('janitor', P.mulDiv(9), 4), s('spider', P.mulDiv(5), 2)],
			[s('janitor', P.mulDiv(9), 6), s('spider', P.mulDiv(5), 3)],
			[s('janitor', P.mulDiv(9), 3), s('janitor', P.mulDiv(16, 6), 4), s('spider', P.mulDiv(5), 3)],
		],
	},
	{
		id: '3',
		name: 'Brackets',
		desc: 'Mixed operators and brackets, single digits.',
		requires: ['2'],
		walkTime: WALK,
		spawn: [0.14, 0.57],
		waveTime: 45,
		crate: P.mixed1Hard,
		node: [2, 0],
		district: 'Old Town',
		bounty: pay(2, 6, 10, 10),
		waves: [
			[s('janitor', P.mixed1Easy, 4), s('spider', P.addSub1, 2)],
			[s('janitor', P.mixed1, 3), s('trooper', P.mixed1, 3), s('spider', P.mulDiv(9), 3)],
			[s('trooper', P.mixed1, 3), s('trooper', P.mixed1Hard, 4), s('spider', P.mulDiv(9), 3)],
		],
	},
	{
		id: '4',
		name: 'Big Sums',
		desc: 'Two- and three-digit addition and subtraction. Last wave: four-digit sums.',
		requires: ['3'],
		walkTime: WALK,
		waveTime: 50,
		crate: P.add4,
		node: [3, 0],
		district: 'Bank Quarter',
		// brutes carry the 4-digit sums; trooper pay trimmed to keep the level's total near 212
		bounty: pay(2, 6, 12, 25),
		waves: [
			[s('janitor', P.add22, 4), s('spider', P.addSub21, 2)],
			[s('janitor', P.add22, 2), s('trooper', P.addSub23, 4), s('spider', P.addSub21, 3)],
			[s('trooper', P.addSub23, 3), s('brute', P.add4, 3), s('spider', P.add22, 3)],
		],
	},
	{
		id: '5',
		name: 'Hard Multiplication',
		desc: '2-digit × 1-digit. Miniboss: 2-digit × 2-digit.',
		requires: ['4'],
		walkTime: WALK,
		spawn: [0, 0.46],
		waveTime: 55,
		crate: P.mul(2, 1, 6),
		node: [4, 0],
		district: 'Factory District',
		bounty: pay(3, 6, 28, 28),
		waves: [
			[s('janitor', P.mul(2, 1), 4), s('spider', P.mulDiv(9), 2)],
			[s('trooper', P.mul(2, 1), 4), s('spider', P.mulDiv(9), 3)],
			[
				s('juggernaut', P.mulParts(2, 2, true, 20)),
				s('trooper', P.mul(2, 1), 2),
				s('spider', P.mulDiv(9), 3),
			],
		],
	},
	{
		id: '5.5',
		node: [4, -1.2],
		name: 'Juggernaut',
		desc: 'The 2-digit × 2-digit boss, twice. Use the Infrared Scope to see their sub-problems.',
		requires: ['5'],
		walkTime: WALK,
		waveTime: 70,
		crate: P.mul(2, 1),
		waves: [
			[s('juggernaut', P.mulParts(2, 2, true, 20))],
			[s('juggernaut', P.mulParts(2, 2, true, 20))],
		],
	},
	{
		id: '6',
		name: 'Hard Mixed',
		desc: '2-digit × 1-digit, division to 16, two-digit ±.',
		requires: ['5'],
		walkTime: WALK,
		spawn: [0, 0.46],
		waveTime: 55,
		crate: P.mixed6Hard,
		node: [5, 0],
		district: 'Rail Yard',
		bounty: pay(3, 6, 28, 33),
		waves: [
			[s('janitor', P.mixed6Easy, 4), s('spider', P.mulDiv(12), 2)],
			[s('janitor', P.mixed6Easy, 2), s('trooper', P.mixed6, 4), s('spider', P.mulDiv(12), 3)],
			[s('trooper', P.mixed6, 3), s('brute', P.mixed6Hard, 3), s('spider', P.mulDiv(12), 3)],
		],
	},
	{
		id: '7',
		name: 'Triple Digits',
		desc: '3-digit × 1-digit. Boss: 3-digit × 2-digit.',
		requires: ['6'],
		walkTime: WALK,
		spawn: [0, 0.39],
		waveTime: 60,
		crate: P.mul(3, 1),
		node: [6, 0],
		district: 'Downtown',
		bounty: pay(4, 7, 35, 40),
		waves: [
			[s('janitor', P.mul(2, 1), 3), s('trooper', P.mul(3, 1), 2), s('spider', P.mulDiv(12), 2)],
			[s('trooper', P.mul(3, 1), 3), s('brute', P.mul(3, 1, 6), 2), s('spider', P.mulDiv(12), 3)],
			[
				s('titan', P.mulParts(3, 2, true)),
				s('trooper', P.mul(3, 1), 2),
				s('spider', P.mulDiv(12), 3),
			],
		],
	},
	{
		id: '7.5',
		node: [6, -1.2],
		name: 'Titan',
		desc: 'The 3-digit × 2-digit boss, twice. Use the Infrared Scope to see their sub-problems.',
		requires: ['7'],
		walkTime: WALK,
		waveTime: 90,
		crate: P.mul(3, 1),
		waves: [[s('titan', P.mulParts(3, 2, true))], [s('titan', P.mulParts(3, 2, true))]],
	},
	{
		id: '8',
		name: 'Powers',
		desc: 'Squares up to 40², cubes up to 10³.',
		requires: ['7'],
		walkTime: WALK,
		waveTime: 50,
		crate: P.powersHard,
		node: [7, 0],
		district: 'Power Plant',
		bounty: pay(4, 7, 36, 44),
		waves: [
			[s('janitor', P.squaresEasy, 4), s('spider', P.squaresEasy, 2)],
			[s('janitor', P.powers, 2), s('trooper', P.powers, 4), s('spider', P.squaresEasy, 3)],
			[s('trooper', P.powers, 3), s('brute', P.powersHard, 4), s('spider', P.squaresEasy, 3)],
		],
	},
	{
		id: '9',
		name: 'The Overlord',
		desc: 'Titans: add up nine partial products. Overlord: 3-digit × 3-digit.',
		requires: ['8'],
		walkTime: WALK,
		waveTime: 100,
		crate: P.mul(3, 1),
		node: [8, 0],
		district: 'Robot Citadel',
		bounty: pay(5, 8, 40, 50),
		waves: [
			[s('titan', P.partialSum), s('trooper', P.citadelTrooper, 3), s('spider', P.addSub33, 3)],
			[
				s('titan', P.partialSum),
				s('trooper', P.citadelTrooper, 2),
				s('brute', P.citadelBrute, 2),
				s('spider', P.addSub33, 3),
			],
			// the overlord comes alone, once the road is clear
			[s('overlord', P.mulParts(3, 3, true))],
		],
	},
	{
		id: '9.1',
		node: [8, 1.2],
		name: 'Partial Sums',
		desc: 'Two citadel titans in a row: add up nine partial products. Use the Infrared Scope to see their sub-problems.',
		requires: ['9'],
		walkTime: WALK,
		waveTime: 120,
		crate: P.mul(3, 1),
		waves: [[s('titan', P.partialSum)], [s('titan', P.partialSum)]],
	},
	{
		id: '9.5',
		node: [8, -1.2],
		name: 'Overlord',
		desc: '3-digit × 3-digit. Use the Infrared Scope to see their sub-problems.',
		requires: ['9'],
		walkTime: WALK,
		waveTime: 180,
		crate: P.mul(3, 1),
		waves: [[s('overlord', P.mulParts(3, 3, true))], [s('overlord', P.mulParts(3, 3, true))]],
	},

	// ---------- Secrets' Citadel: mental-math shortcuts, off level 3 ----------
	secret(
		1,
		'Complements',
		'A spider swarm of 100 − n and 1000 − n: every digit goes to 9, the last one to 10 (1000 − 487 = 513). Brutes: 10000 − n.',
		{
			node: [2.6, -2.4],
			spawn: [0, 0.25],
			waveTime: 45,
			crate: S.complement(3),
			bounty: { spider: 6, brute: 20 },
			waves: [
				[s('spider', S.complement(2), 6), s('spider', S.complement(3), 2)],
				[s('spider', S.complement(3), 8)],
				[s('spider', S.complement(3), 6), s('brute', S.complement(4, true), 3)],
			],
		},
	),
	secret(
		2,
		'Overshooting',
		'Go past, then come back: 643 − 98 = 643 − 100 + 2, and 59 × 7 = 60 × 7 − 7. Boss: 398 × 47 = 400 × 47 − 2 × 47.',
		{
			node: [3.6, -3.6],
			crate: S.overMul(0),
			bounty: { janitor: 6, trooper: 14, brute: 25, juggernaut: 60 },
			waves: [
				[s('janitor', S.overSub(false), 4), s('janitor', S.overMul(0), 2)],
				[
					s('janitor', S.overSub(false), 2),
					s('trooper', S.overMul(0), 3),
					s('trooper', S.overSub(true), 2),
				],
				[s('juggernaut', S.overMul(2)), s('trooper', S.overMul(1), 2), s('brute', S.overMul(1), 2)],
			],
		},
	),
	secret(
		3,
		'Squares',
		'Squares below 100: go to the nearest ten and the same distance the other way, then add the distance squared. 47² = 50 × 44 + 3².',
		{
			node: [5, -2.6],
			crate: S.square2(11, 40),
			bounty: { janitor: 6, trooper: 14, brute: 25 },
			waves: [
				[s('janitor', S.square2(11, 40), 5)],
				[s('janitor', S.square2(11, 60), 2), s('trooper', S.square2(41, 99), 4)],
				[s('trooper', S.square2(41, 99), 3), s('brute', S.square3(1, 9), 3)],
			],
		},
	),
	secret(
		4,
		'Three-Digit Squares',
		'The same trick with hundreds: 532² = 500 × 564 + 32². Boss: a titan whose d² needs the trick too.',
		{
			node: [6.4, -2.6],
			spawn: [0, 0.3],
			waveTime: 70,
			crate: S.square3(1, 9),
			bounty: { janitor: 8, trooper: 20, brute: 30, titan: 80 },
			waves: [
				[s('janitor', S.square3(1, 9), 4)],
				[s('janitor', S.square3(1, 9), 2), s('trooper', S.square3(11, 30), 3)],
				[
					s('titan', S.square3(11, 49, true)),
					s('trooper', S.square3(11, 49), 2),
					s('brute', S.square3(31, 49), 2),
				],
			],
		},
	),
	secret(
		5,
		'Fives & Tens',
		'A spider swarm. 65²: 6 × 7 = 42, then 25, so 4225. 43 × 47 (same front, backs adding to 10): 4 × 5 = 20, then 3 × 7 = 21, so 2021. Brutes: 3 digits, like 385² and 383 × 387 (38 × 39 first).',
		{
			node: [5, -3.9],
			spawn: [0, 0.25],
			waveTime: 45,
			crate: S.fiveTen(1, 9),
			bounty: { spider: 6, brute: 20 },
			waves: [
				[s('spider', S.square5(1, 9), 4), s('spider', S.tenPair(1, 9), 3)],
				[s('spider', S.fiveTen(1, 9), 9)],
				[s('spider', S.fiveTen(1, 9), 7), s('brute', S.fiveTen(10, 99), 3)],
			],
		},
	),
	secret(
		6,
		'Close Together',
		'(z + a)(z + b) = z(z + a + b) + ab: 107 × 111 = 100 × 118 + 7 × 11, and 96 × 97 = 100 × 93 + 4 × 3. Boss: near 1000.',
		{
			node: [6.4, -3.9],
			crate: S.closeTogether(TENS, 6),
			bounty: { janitor: 6, trooper: 14, brute: 25, juggernaut: 60 },
			waves: [
				[s('janitor', S.closeTogether(TENS, 6), 5)],
				[s('janitor', S.closeTogether(TENS, 6), 2), s('trooper', S.closeTogether([100], 15, 9), 4)],
				[
					s('juggernaut', S.closeTogether([1000], 30, 0)),
					s('trooper', S.closeTogether([100], 15, 9), 2),
					s('brute', S.closeTogether(HUNDREDS, 9), 2),
				],
			],
		},
	),
	secret(
		7,
		'Mental Division',
		'Divide left to right, a digit of the answer at a time: 1372 ÷ 4 = 1200 ÷ 4 + 160 ÷ 4 + 12 ÷ 4 = 343.',
		{
			node: [5, -5.2],
			crate: S.divide(2, 3, 9),
			bounty: { janitor: 6, trooper: 14, brute: 25 },
			waves: [
				[s('janitor', S.divide(2, 2, 9), 5)],
				[s('janitor', S.divide(2, 3, 9), 2), s('trooper', S.divide(3, 3, 9), 4)],
				[s('trooper', S.divide(3, 3, 9), 3), s('brute', S.divide(4, 6, 9), 3)],
			],
		},
	),
	secret(
		8,
		'Two-Digit Divisors',
		'The same, dividing by 11 to 99: 1768 ÷ 34 = 1700 ÷ 34 + 68 ÷ 34 = 52. Boss: a 3-digit answer.',
		{
			node: [6.4, -5.2],
			spawn: [0, 0.35],
			waveTime: 60,
			crate: S.divide(2, 11, 19),
			bounty: { janitor: 8, trooper: 18, brute: 30, juggernaut: 70 },
			waves: [
				[s('janitor', S.divide(2, 11, 19), 4)],
				[s('janitor', S.divide(2, 11, 19), 2), s('trooper', S.divide(2, 21, 99), 3)],
				[
					s('juggernaut', S.divide(3, 21, 99)),
					s('trooper', S.divide(2, 21, 99), 2),
					s('brute', S.divide(3, 11, 19), 2),
				],
			],
		},
	),
	secret(
		9,
		'Roots',
		'Crowds of juggernauts (square roots) and titans (cube roots). Front digit: the biggest square or cube that fits. A cube root ends in the digit whose cube ends the same way (…432 → 8). A square ending in 9 has a root ending in 3 or 7: compare with 75² to choose.',
		{
			node: [3.6, -5],
			waveTime: 60,
			crate: S.sqrtRoot(11, 31),
			bounty: { juggernaut: 15, titan: 30 },
			waves: [
				[s('juggernaut', S.sqrtRoot(11, 31), 3), s('juggernaut', S.sqrtRoot(32, 99))],
				[s('juggernaut', S.sqrtRoot(32, 99), 3), s('titan', S.cbrtRoot(11, 49), 2)],
				[s('juggernaut', S.sqrtRoot(32, 99), 3), s('titan', S.cbrtRoot(11, 99), 3)],
			],
		},
	),
	secret(
		10,
		'Day of the Week',
		'Answer with the day itself (tap it, or type it). Month code + date + year code, mod 7: 0 is Sunday, 6 is Saturday. The Infrared Scope pins the codes to the corner.',
		{
			node: [2.4, -4.9],
			spawn: [0, 0.3],
			waveTime: 60,
			crate: S.weekday(2026, 2026),
			bounty: { janitor: 8, trooper: 20, brute: 30 },
			sheet: S.WEEKDAY_SHEET,
			waves: [
				[s('janitor', S.weekday(2026, 2026), 4)],
				[s('janitor', S.weekday(2000, 2099), 2), s('trooper', S.weekday(1900, 2099), 3)],
				[s('trooper', S.weekday(1900, 2099), 3), s('brute', S.weekday(1800, 2199), 2)],
			],
		},
	),

	// ---------- Junior track: slow, gentle, no spiders; leads into level 2 ----------
	junior('j1', 'Tiny Sums', 'Adding numbers up to 5.', 1, [
		[s('janitor', P.addUpTo(5), 4)],
		[s('janitor', P.addUpTo(5), 5)],
		[s('janitor', P.addUpTo(5), 6)],
	]),
	junior(
		'j2',
		'Adding Up',
		'Adding numbers up to 9. Boss: a brute with two-digit addition.',
		2,
		[
			[s('janitor', P.addUpTo(9), 5)],
			[s('janitor', P.addUpTo(9), 5)],
			[{ ...s('brute', P.add2Parts), boss: true }, s('janitor', P.addUpTo(9), 5)],
		],
		P.add2Parts,
	),
	junior('j3', 'Take Away', 'Subtracting single digits.', 3, [
		[s('janitor', P.subSingle, 4)],
		[s('janitor', P.subSingle, 5)],
		[s('janitor', P.subSingle, 6)],
	]),
	junior('j4', 'Little Times', 'Multiplying numbers up to 7.', 4, [
		[s('janitor', P.mulUpTo(7), 4)],
		[s('janitor', P.mulUpTo(7), 3), s('trooper', P.mulUpTo(7), 2)],
		[s('janitor', P.mulUpTo(7), 3), s('trooper', P.mulUpTo(7), 3)],
	]),
	junior(
		'j5',
		'Mix It Up',
		'Adding, taking away and times. Boss: the Toybox, with two-digit subtraction.',
		5,
		[
			[s('janitor', P.juniorMixed, 4)],
			[s('janitor', P.juniorMixed, 3), s('trooper', P.juniorMixed, 2)],
			[s('toybox', P.sub2Parts), s('janitor', P.juniorMixed, 3), s('trooper', P.juniorMixed, 2)],
		],
		P.sub2Parts,
	),
	junior('j6', 'Teen Sums', 'A number under 20 plus or minus one under 10.', 6, [
		[s('janitor', P.addSubTeens, 4)],
		[s('janitor', P.addSubTeens, 3), s('trooper', P.addSubTeens, 2)],
		[s('janitor', P.addSubTeens, 3), s('trooper', P.addSubTeens, 3)],
	]),
	junior(
		'j7',
		'Times Tables',
		'Multiplying numbers up to 11. Boss: the Toybox, with 11 × a 4-digit number.',
		7,
		[
			[s('janitor', P.mulUpTo(11), 4)],
			[s('janitor', P.mulUpTo(11), 3), s('trooper', P.mulUpTo(11), 2)],
			[s('toybox', P.elevenParts), s('janitor', P.mulUpTo(11), 3), s('trooper', P.mulUpTo(11), 3)],
		],
		P.mulUpTo(11),
	),
	junior(
		'j8',
		'Long Problems',
		'Two to four numbers, all adding and taking away, or all times. Boss: the Juggernaut, with teen × teen.',
		8,
		[
			[s('janitor', P.juniorChain, 4)],
			[s('janitor', P.juniorChain, 3), s('trooper', P.juniorChain, 2)],
			[
				s('juggernaut', P.teenMulParts),
				s('janitor', P.juniorChain, 3),
				s('trooper', P.juniorChain, 2),
			],
		],
		P.teenMulParts,
	),

	// ---------- The Academy: advanced branches off level 5 ----------
	academy(
		'n1',
		'GCD & LCM',
		'Greatest common divisors, least common multiples, counting divisors.',
		['5'],
		[1.5, 2],
		[A.gcdLcm, A.lcm, A.divisors],
		{ depth: 1 },
	),
	academy(
		'n2',
		'Clock Math',
		'Remainders: a mod m, sums and products mod m, powers mod m.',
		['n1'],
		[1.5, 3.4],
		[A.modBasic, A.modOps, A.modPow],
		{ depth: 2 },
	),
	academy(
		'n3',
		'Inverses',
		'Modular inverses and solving ax ≡ b (mod p). Answers are between 0 and m − 1.',
		['n2'],
		[1.5, 4.8],
		[A.modInverse, A.linearCongruence, A.modInverseHard],
		{ depth: 3 },
	),
	academy(
		'n4',
		'Remainders',
		'The Chinese remainder theorem: the smallest x ≥ 0. Boss: three congruences.',
		['n3'],
		[1.5, 6.2],
		[A.crtEasy, A.crtMid, A.crt3(false)],
		{ depth: 4, boss: s('toybox', A.crt3(true)) },
	),
	academy(
		'p1',
		'Counting',
		'Factorials, permutations, word arrangements and codes.',
		['5'],
		[3, 2],
		[A.factorial, A.permutations, A.codes],
		{ depth: 1 },
	),
	academy(
		'p2',
		'Choosing',
		'Binomial coefficients, handshakes and committees. Boss: big binomials.',
		['p1'],
		[3, 3.4],
		[A.binomEasy, A.binomMid, A.committees],
		{ depth: 2, boss: s('juggernaut', A.binomBoss) },
	),
	academy(
		'p3',
		'Odds',
		'Probability with dice, coins and draws. Answer as a fraction.',
		['p2'],
		[3, 4.8],
		[A.probEasy, A.probDice, A.probDraws],
		{ depth: 3, palette: ['frac'] },
	),
	academy(
		'p4',
		'Expected Value',
		'Expected values of dice, games and distributions.',
		['p3'],
		[3, 6.2],
		[A.expectEasy, A.expectGame, A.expectTable],
		{ depth: 4, palette: ['frac'] },
	),
	academy(
		'a1',
		'Logarithms',
		'Evaluate logs, use the log rules, solve exponentials.',
		['5'],
		[5, 2],
		[A.logEasy, A.logRules, A.logSolve],
		{ depth: 1 },
	),
	academy(
		'a2',
		'Polynomials',
		'Roots (as a list like 2, −3) and factoring. Brutes: the quadratic formula, simplified (± works): real roots in wave 2, complex in wave 3.',
		['a1'],
		[5, 3.4],
		[A.quadRoots, A.factorMonic, A.quadFormula],
		{
			depth: 2,
			palette: A2_KEYS,
			waves: [
				[s('janitor', A.quadRoots, 4)],
				[
					s('janitor', A.quadRoots, 2),
					s('trooper', A.factorMonic, 3),
					// the brute drops in last
					{ ...s('brute', A.quadFormulaReal), boss: true },
				],
				[s('trooper', A.factorMonic, 3), { ...s('brute', A.quadFormulaComplex), boss: true }],
			],
		},
	),
	{
		id: 'a2.1',
		name: 'Rational Roots',
		desc: "Possible rational roots of ax² + bx + c: ±(divisors of c)/(divisors of a). Brutes: divide a cubic by x − r. Spiders: A2's problems.",
		badge: 'A2.1',
		requires: ['a2'],
		walkTime: WALK,
		spawn: [0, 0.4],
		waveTime: 75,
		crate: A.possibleRoots,
		node: [5.75, 2.7],
		theme: 'acad',
		latex: { palette: A21_KEYS },
		bounty: pay(4, 10, 38, 48),
		waves: [
			[s('janitor', A.possibleRoots, 3), s('spider', A2_MIX, 3), s('brute', A.cubicDivide)],
			[
				s('janitor', A.possibleRoots, 2),
				s('trooper', A.possibleRoots, 2),
				s('spider', A2_MIX, 3),
				s('brute', A.cubicDivide, 2),
			],
			[s('trooper', A.possibleRoots, 3), s('spider', A2_MIX, 4)],
		],
	},
	{
		id: 'a2.5',
		name: 'Third Power',
		desc: 'The cubic boss, twice: all three roots. Use the Infrared Scope to walk through the rational root theorem.',
		badge: 'A2.5',
		requires: ['a2.1'],
		walkTime: WALK,
		spawn: [0, 0.4],
		waveTime: 90,
		crate: A.factorMonic,
		node: [5.75, 4.1],
		theme: 'acad',
		latex: { palette: A2_KEYS },
		bounty: pay(4, 10, 38, 48),
		waves: [[s('titan', A.cubicBoss)], [s('titan', A.cubicBoss)]],
	},
	academy(
		'a3',
		'Complex Numbers',
		'Add, multiply and divide a + bi; powers of i; moduli.',
		['a2'],
		[5, 4.8],
		[A.complexAdd, A.complexMul, A.complexHard],
		{ depth: 3, palette: ['i', 'plus', 'frac'] },
	),
	academy(
		'a4',
		'Trigonometry',
		'Exact values in radians, then trig equations. Brutes: all solutions, double angles, and sum and difference angles.',
		['a3'],
		[5, 6.2],
		[A.trigEasy, A.trigMid, A.trigHard],
		{
			depth: 4,
			palette: ['frac', 'sqrt', 'pi', 'plus', 'comma'],
			// every wave has a sin, a cos and a tan whose answer isn't 0 or ±1
			waves: [
				[
					s('janitor', A.trigReal('sin', false)),
					s('janitor', A.trigReal('cos', false)),
					s('janitor', A.trigReal('tan', false)),
					s('janitor', A.trigEasy),
				],
				[
					s('janitor', A.trigEasy),
					s('trooper', A.trigReal('sin', true)),
					s('trooper', A.trigReal('cos', true)),
					s('trooper', A.trigReal('tan', true)),
					s('trooper', A.trigSmallest),
				],
				[
					s('trooper', A.trigReal('sin', true)),
					s('trooper', A.trigReal('cos', true)),
					s('trooper', A.trigReal('tan', true)),
					s('brute', A.trigHard, 3),
				],
			],
		},
	),
	academy(
		'l1',
		'Vectors',
		'Dot products, sums, lengths, matrix × vector, a(x, y, z) ± b(x, y, z). Boss: cross products. Type vectors as a, b, c.',
		['5'],
		[6.5, 2],
		[A.dotOrSum, A.vecMid, A.vecLin],
		{
			depth: 1,
			palette: ['comma'],
			boss: s('titan', A.crossBoss),
			waves: [
				[s('janitor', A.dotOrSum, 4)],
				[s('titan', A.crossBoss), s('janitor', A.dotOrSum, 2), s('trooper', A.vecMid, 2)],
				[s('titan', A.crossBoss), s('trooper', A.vecMid, 2), s('brute', A.vecLin, 2)],
			],
		},
	),
	academy(
		'l2',
		'Matrix Products',
		'2×2 and 2×3 products and squares. Boss: a 3×3 product.',
		['l1'],
		[6.5, 3.4],
		[A.matMulEasy, A.matMulMid, A.matMulHard],
		{ depth: 2, palette: ['mat2', 'mat3'], boss: s('titan', A.matMulBoss) },
	),
	academy(
		'l3',
		'Determinants',
		'2×2, 3×3 and triangular determinants. Boss: a 4×4 by cofactor expansion.',
		['l2'],
		[6.5, 4.8],
		[A.det2, A.det3, A.det3Hard],
		{ depth: 3, boss: s('titan', A.det4Boss) },
	),
	academy(
		'l4',
		'Systems & Eigenvalues',
		'Solve 2×2 systems as (x, y), find eigenvalues, invert matrices.',
		['l3'],
		[6.5, 6.2],
		[A.system2, A.eigen, A.inverse2],
		{ depth: 4, palette: ['vec2', 'comma', 'frac', 'mat2'] },
	),
	academy(
		'c1',
		'Limits',
		'Limits by substitution and by cancelling factors.',
		['a4'],
		[2, 7.8],
		[A.limPoly, A.limCancel, A.limHard],
		{ depth: 5 },
	),
	academy(
		'c2',
		'Limits at Infinity',
		'Rational functions at infinity and trig limits.',
		['c1'],
		[3, 7.8],
		[A.limInf, A.limInfMixed, A.limTrig],
		{ depth: 5, palette: ['frac'] },
	),
	academy(
		'c3',
		'Derivatives',
		'Polynomial derivatives (type the polynomial), slopes at a point, second derivatives.',
		['c2'],
		[4, 7.8],
		[A.derivPoly, A.derivAt, A.derivSecond],
		{ depth: 5, palette: ['x', 'pow', 'plus', 'frac'] },
	),
	academy(
		'c4',
		'Derivative Rules',
		'Product, chain and quotient rules at a point.',
		['c3'],
		[5, 7.8],
		[A.derivProduct, A.derivChain, A.derivQuotient],
		{ depth: 6, palette: ['frac'] },
	),
	academy(
		'c5',
		'Integrals',
		'Definite integrals of polynomials. Boss: F(b) − F(a).',
		['c4'],
		[6, 7.8],
		[A.integralLinear, A.integralQuad, A.integralCubic],
		{ depth: 6, palette: ['frac'], boss: s('toybox', A.integralBoss) },
	),
	academy(
		'c6',
		'Integration Techniques',
		'Substitution, integration by parts and improper integrals.',
		['c5'],
		[7, 7.8],
		[A.integralSub, A.integralParts, A.integralImproper],
		{ depth: 6, palette: ['frac', 'pi'] },
	),
	academy(
		'c7',
		'Series',
		'Arithmetic and geometric sums, telescoping and infinite series.',
		['c6'],
		[8, 7.8],
		[A.seriesEasy, A.seriesGeo, A.seriesHard],
		{ depth: 7, palette: ['frac'] },
	),
	academy(
		'd1',
		'Separable Equations',
		'Solve y′ = f(x), y′ = ky and other separable equations, then evaluate.',
		['c6'],
		[6.5, 9.3],
		[A.odeSimple, A.odeExp, A.odeSeparable],
		{ depth: 7 },
	),
	academy(
		'd2',
		'Growth & Decay',
		'Half-lives, doubling, cooling and equilibria.',
		['d1'],
		[6.5, 10.7],
		[A.halfLife, A.cooling, A.equilibrium],
		{ depth: 7 },
	),
	academy(
		'd3',
		'Second Order',
		'Characteristic roots (real or complex, as a list) and initial value problems. Boss: a full IVP.',
		['d2'],
		[6.5, 12.1],
		[A.charRoots, A.charComplex, A.odeIvp(false)],
		{ depth: 7, palette: ['i', 'plus', 'comma'], boss: s('titan', A.odeIvp(true)) },
	),
	academy(
		'v1',
		'Gradients',
		'Gradients at a point (as vectors) and directional derivatives.',
		['c6'],
		[8.2, 9.3],
		[A.gradient2, A.gradient3, A.directional],
		{ depth: 7, palette: ['vec2', 'vec3', 'comma', 'frac'] },
	),
	academy(
		'v2',
		'Div & Curl',
		'Divergence, curl and the Laplacian at a point.',
		['v1'],
		[8.2, 10.7],
		[A.divergence, A.curl, A.laplacian],
		{ depth: 7, palette: ['vec3', 'comma'] },
	),
	academy(
		'v3',
		'Field Integrals',
		'Double integrals over rectangles and line integrals of gradient fields. Boss: f(B) − f(A).',
		['v2'],
		[8.2, 12.1],
		[A.doubleLinear, A.doubleProduct, A.lineIntegral(false)],
		{ depth: 7, palette: ['frac'], boss: s('toybox', A.lineIntegral(true)) },
	),
];

/**
 * Boss rematches for levels whose boss has no ".5" level of its own: the boss alone, once a
 * wave, twice (like 9.5). Each sits next to its level on the map and uses its district.
 */
const BOSS_REMATCHES: [string, [number, number], string][] = [
	['j2', [-4.5, -3.8], 'Brute'],
	['j5', [-1.5, -3.8], 'Toybox'],
	['j7', [0.5, -3.8], 'Elevens'],
	['j8', [1.5, -3.8], 'Teen Times'],
	['n4', [0.6, 6.2], 'Chinese Congruence'],
	['l1', [7.4, 2], 'Cross Product'],
	['p2', [3.9, 3.4], 'Big Binomial'],
	['l2', [7.4, 3.4], 'Triple Matrix'],
	['l3', [7.4, 4.8], 'Determination'],
	['c5', [5.5, 8.6], 'Definite Integral'],
	['d3', [5.6, 12.1], 'Order Up'],
	['v3', [9.1, 12.1], 'Line Integral'],
];
const isBossSpawn = (sp: Spawn) => ROBOTS[sp.type].boss || !!sp.boss;
for (const [parentId, node, name] of BOSS_REMATCHES) {
	const at = LEVELS.findIndex((l) => l.id === parentId);
	const parent = LEVELS[at];
	const boss = parent.waves.flat().find(isBossSpawn);
	if (!boss) throw new Error(`level ${parentId} has no boss`);
	const one: Spawn = { ...boss, count: 1 };
	LEVELS.splice(at + 1, 0, {
		...parent,
		id: `${parentId}.5`,
		name,
		desc: `${parent.name}'s boss, twice. Use the Infrared Scope to see its sub-problems.`,
		badge: `${parent.badge ?? parentId}.5`,
		requires: [parentId],
		node,
		theme: themeOf(parent),
		waves: [[one], [one]],
	});
}
