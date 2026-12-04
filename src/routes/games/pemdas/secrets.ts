/**
 * Secrets' Citadel: the shortcuts from Arthur Benjamin's "Secrets of Mental Math". Every
 * generator's sub-problems (shown by the Infrared Scope) walk through the shortcut itself.
 */
import { type Gen, type Part, pick, r } from './problems';

const part = (text: string, answer: number, stage = 0): Part => ({
	text,
	answer,
	revealed: false,
	stage,
});

// ---------- complements ----------
/**
 * 10ᵏ − n with n a k-digit number (k = `digits`): every digit goes to 9, the last one to 10.
 * With `parts`, one sub-problem per digit, adding up to the answer (1000 − 487: 500 + 10 + 3).
 */
export const complement =
	(digits: number, parts = false): Gen =>
	() => {
		const base = 10 ** digits;
		let n = 0;
		do n = r(base / 10 + 1, base - 1);
		while (n % 10 === 0);
		const p = { text: `${base} − ${n}`, answer: base - n };
		if (!parts) return p;
		const ds = String(n).split('').map(Number);
		return {
			...p,
			sumParts: true,
			parts: ds.map((d, i) => {
				const place = 10 ** (ds.length - 1 - i);
				const top = i === ds.length - 1 ? 10 : 9;
				return part(`${top * place} − ${d * place}`, (top - d) * place);
			}),
		};
	};

// ---------- overshooting ----------
/**
 * a − b with b just under a round number R: subtract R, then add back what you overshot.
 * `big`: R is a hundred (200..900) and a has four digits; otherwise R is a ten (20..100).
 */
export const overSub =
	(big: boolean): Gen =>
	() => {
		const R = big ? r(2, 9) * 100 : r(2, 10) * 10;
		const e = big ? r(1, 4) : r(1, 2);
		const b = R - e;
		const a = big ? r(1000, 3000) : r(R + 11, 999);
		return {
			text: `${a} − ${b}`,
			answer: a - b,
			parts: [part(`${a} − ${R}`, a - R, 0), part(`${a - R} + ${e}`, a - b, 1)],
		};
	};
/**
 * (R − e) × m: multiply by the round number, then take off the overshoot.
 * `kind`: 0 is 2-digit × 1-digit (59 × 7), 1 is 3-digit × 1-digit (398 × 6),
 * 2 is 3-digit × 2-digit (398 × 47 = 400 × 47 − 2 × 47, the boss).
 */
export const overMul =
	(kind: 0 | 1 | 2): Gen =>
	() => {
		const R = kind === 0 ? r(2, 10) * 10 : r(2, 9) * 100;
		const e = kind === 0 ? r(1, 2) : r(1, 3);
		const m = kind === 2 ? pick([r(12, 19), r(21, 99)]) : r(3, 9);
		if (m % 10 === 0) return overMul(kind)();
		const a = R - e;
		return {
			text: `${a} × ${m}`,
			answer: a * m,
			parts: [
				part(`${R} × ${m}`, R * m, 0),
				part(`${e} × ${m}`, e * m, 0),
				part(`${R * m} − ${e * m}`, a * m, 1),
			],
		};
	};

// ---------- squares ----------
/**
 * A² = (A − d)(A + d) + d², with A ± d a round number (a multiple of `unit`):
 * 47² = 50 × 44 + 3². Returns the parts, the last one adding them up.
 * `nest`: also split d² the same way (for 3-digit squares with a 2-digit d).
 */
function squareParts(A: number, unit: number, nest: boolean): Part[] {
	const u = Math.round(A / unit) * unit;
	const d = Math.abs(A - u);
	const o = 2 * A - u;
	if (nest && d > 10 && d % 10 !== 0) {
		const [inner, sum] = [squareParts(d, 10, false), u * o];
		// stage 0: the big product and d's own pieces; stage 1: d²; stage 2: the total
		return [
			part(`${u} × ${o}`, sum, 0),
			...inner.slice(0, 2),
			{ ...inner[2], stage: 1 },
			part(`${sum} + ${d * d}`, A * A, 2),
		];
	}
	return [
		part(`${u} × ${o}`, u * o, 0),
		part(`${d}²`, d * d, 0),
		part(`${u * o} + ${d * d}`, A * A, 1),
	];
}
/** a 2-digit square, A from lo to hi (never a multiple of 10) */
export const square2 =
	(lo: number, hi: number): Gen =>
	() => {
		let A = 0;
		do A = r(lo, hi);
		while (A % 10 === 0);
		return { text: `${A}²`, answer: A * A, parts: squareParts(A, 10, false) };
	};
/**
 * a 3-digit square at most `far` from a multiple of 100 (and at least `near`):
 * 532² = 500 × 564 + 32². `nest`: d² gets split too (the titan).
 */
export const square3 =
	(near: number, far: number, nest = false): Gen =>
	() => {
		for (;;) {
			const d = r(near, far);
			if (d % 10 === 0 || (nest && d < 11)) continue;
			const A = r(1, 9) * 100 + pick([d, -d]);
			if (A < 101 || A > 999) continue;
			return { text: `${A}²`, answer: A * A, parts: squareParts(A, 100, nest) };
		}
	};

// ---------- fives and tens ----------
/** (10t + 5)² = t(t + 1) followed by 25: 65² = 42|25 */
export const square5 =
	(lo: number, hi: number): Gen =>
	() => {
		const t = r(lo, hi);
		const n = 10 * t + 5;
		const head = t * (t + 1);
		return {
			text: `${n}²`,
			answer: n * n,
			parts: [part(`${t} × ${t + 1}`, head, 0), part(`${head * 100} + 25`, n * n, 1)],
		};
	};
/**
 * Same front, last digits adding to 10: 43 × 47 = 4 × 5 followed by 3 × 7 = 20|21.
 * The front t is from lo to hi (above 9 makes 3-digit numbers, like 123 × 127).
 */
export const tenPair =
	(lo: number, hi: number): Gen =>
	() => {
		const t = r(lo, hi);
		let b = 5;
		while (b === 5) b = r(1, 9);
		const c = 10 - b;
		const [x, y] = [10 * t + b, 10 * t + c];
		const head = t * (t + 1);
		return {
			text: `${x} × ${y}`,
			answer: x * y,
			parts: [
				part(`${t} × ${t + 1}`, head, 0),
				part(`${b} × ${c}`, b * c, 0),
				part(`${head * 100} + ${b * c}`, x * y, 1),
			],
		};
	};
/** half squares of numbers ending in 5, half same-front pairs */
export const fiveTen =
	(lo: number, hi: number): Gen =>
	() =>
		Math.random() < 0.5 ? square5(lo, hi)() : tenPair(lo, hi)();

// ---------- close together ----------
/**
 * (z + a)(z + b) = z(z + a + b) + ab, with a and b on the same side of the round number z:
 * 107 × 111 = 100 × 118 + 7 × 11, and 96 × 97 = 100 × 93 + 4 × 3.
 * `zs`: the round numbers to use; a and b go up to `far` from it.
 */
export const closeTogether =
	(zs: number[], far: number, below = far): Gen =>
	() => {
		const z = pick(zs);
		const down = Math.random() < 0.5 && below > 0;
		const lim = down ? below : far;
		const a0 = r(1, lim);
		let b0 = a0;
		while (b0 === a0) b0 = r(1, lim);
		const [a, b] = [a0, b0].map((x) => (down ? -x : x));
		const [x, y] = [z + a, z + b];
		const big = z * (z + a + b);
		return {
			text: `${x} × ${y}`,
			answer: x * y,
			parts: [
				part(`${z} × ${z + a + b}`, big, 0),
				part(`${Math.abs(a)} × ${Math.abs(b)}`, a * b, 0),
				part(`${big} + ${a * b}`, x * y, 1),
			],
		};
	};

// ---------- division ----------
/**
 * An exact division with a `qDigits`-digit answer and a divisor from dLo to dHi, split left to
 * right into one chunk per digit of the answer: 1372 ÷ 4 = 1200 ÷ 4 + 160 ÷ 4 + 12 ÷ 4.
 */
export const divide =
	(qDigits: number, dLo: number, dHi: number): Gen =>
	() => {
		let d = 0,
			q = 0;
		do d = r(dLo, dHi);
		while (d % 10 === 0 || d === 1);
		do q = r(10 ** (qDigits - 1), 10 ** qDigits - 1);
		while (q % 10 === 0);
		const ds = String(q).split('').map(Number);
		return {
			text: `${q * d} ÷ ${d}`,
			answer: q,
			sumParts: true,
			parts: ds.flatMap((x, i) => {
				const v = x * 10 ** (ds.length - 1 - i);
				return v ? [part(`${v * d} ÷ ${d}`, v)] : [];
			}),
		};
	};

// ---------- roots ----------
/**
 * √N for a perfect square N = R² (R from lo to hi, not a multiple of 10). The scope gives the
 * tens digit (the biggest square under N's hundreds) and, unless N ends in 5, the square
 * halfway between the two possible answers (N ends in 9: 3 or 7; compare N with 75²).
 */
export const sqrtRoot =
	(lo: number, hi: number): Gen =>
	() => {
		let R = 0;
		do R = r(lo, hi);
		while (R % 10 === 0);
		const N = R * R;
		const top = Math.floor(N / 100);
		const t = Math.floor(R / 10);
		const parts = [part(`⌊√${top}⌋`, t)];
		if (R % 10 !== 5) parts.push(part(`${10 * t + 5}²`, (10 * t + 5) ** 2));
		return { text: `√${N}`, answer: R, parts };
	};
/** the last digit of d³ is different for every d */
const CUBE_END = [0, 1, 8, 7, 4, 5, 6, 3, 2, 9];
/**
 * ∛N for a perfect cube N = R³: the tens digit comes from N's thousands, and the ones digit
 * from N's last digit alone (a cube ending in 2 has a root ending in 8).
 */
export const cbrtRoot =
	(lo: number, hi: number): Gen =>
	() => {
		let R = 0;
		do R = r(lo, hi);
		while (R % 10 === 0);
		const N = R ** 3;
		const top = Math.floor(N / 1000);
		return {
			text: `∛${N}`,
			answer: R,
			parts: [
				part(`⌊∛${top}⌋`, Math.floor(R / 10)),
				part(`?³ ends in ${N % 10}`, CUBE_END[N % 10]),
			],
		};
	};

// ---------- day of the week ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** a date from year lo to hi; the answer is its day of the week, Sunday 0 to Saturday 6 */
export const weekday =
	(lo: number, hi: number): Gen =>
	() => {
		const y = r(lo, hi);
		const m = r(0, 11);
		const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
		const d = r(1, days);
		return { text: `${MONTHS[m]} ${d}, ${y}`, answer: new Date(Date.UTC(y, m, d)).getUTCDay() };
	};
/** the answer keys on the day-of-the-week level, Sunday first (the answer is the index) */
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/**
 * A typed day of the week: any start of its name that only one day has ("mon", "th", "f",
 * "saturday"), in any case. Numbers aren't days. Null if it isn't exactly one day.
 */
export const parseWeekday = (raw: string): number | null => {
	const s = raw.trim().toLowerCase();
	if (!s) return null;
	const hits = DAY_NAMES.flatMap((d, i) => (d.startsWith(s) ? [i] : []));
	return hits.length === 1 ? hits[0] : null;
};
/** month codes (non-leap years; in a leap year January and February are one less) */
export const MONTH_CODE = [6, 2, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
/** century codes for 1800s, 1900s, 2000s, 2100s */
export const CENTURY_CODE: Record<number, number> = { 18: 3, 19: 1, 20: 0, 21: 5 };
/** the shortcut itself (tests check it against the calendar) */
export const weekdayByCode = (y: number, m: number, d: number) => {
	const yy = y % 100;
	const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
	const year = CENTURY_CODE[Math.floor(y / 100)] + yy + Math.floor(yy / 4);
	const month = MONTH_CODE[m] - (leap && m < 2 ? 1 : 0);
	return (((month + d + year) % 7) + 7) % 7;
};
/** the Infrared Scope's code sheet on the day-of-the-week level */
export const WEEKDAY_SHEET = [
	'day = month + date + year  (mod 7)',
	'Jan 6  Feb 2  Mar 2  Apr 5',
	'May 0  Jun 3  Jul 5  Aug 1',
	'Sep 4  Oct 6  Nov 2  Dec 4',
	'leap year: Jan 5, Feb 1',
	'year = century + yy + ⌊yy/4⌋',
	'1800s 3  1900s 1  2000s 0  2100s 5',
	'0 Sun 1 Mon 2 Tue 3 Wed',
	'4 Thu 5 Fri 6 Sat',
];
