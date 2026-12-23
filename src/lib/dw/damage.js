// The header's damage ("Damage d10;d10+d4;2d4": the damage roll, then more
// rolls beside it) changed by what moves do to it (see DAMAGE_RE in
// choices.js). Only a size step changes a roll there already (the first die
// of the first); anything else is a new roll, so a player's own edits are
// never lost.

const SIZES = [4, 6, 8, 10, 12, 20];
// "+1d4" is "+d4", so that taking away finds what was added.
const norm = (v) => v.replace(/\s+/g, '').replace(/(^|[+-])1d/gi, '$1d');

export function applyDamage(field, effects) {
	const entries = (field ?? '').split(';').map((s) => s.trim()).filter(Boolean);
	if (!entries.length) entries.push('d6');
	for (const { sign, step, value, load } of effects) {
		if (load) continue;
		const up = sign === '+';
		if (step) {
			// The first die of the damage roll, a size up or down.
			entries[0] = entries[0].replace(/(\d*)d(\d+)/i, (_, n, d) => {
				let i = SIZES.indexOf(+d);
				if (i === -1) i = Math.max(0, SIZES.findIndex((x) => x > +d) - (up ? 1 : 0));
				return `${n}d${SIZES[Math.max(0, Math.min(SIZES.length - 1, i + (up ? 1 : -1)))]}`;
			});
			continue;
		}
		const v = norm(value);
		if (!v) continue;
		// "+d4" stays so: the damage die, whatever it is when rolled (see
		// damageRolls), plus that.
		const roll = v;
		if (up) {
			// One there already, as written or as rolled ("d4" beside a d4
			// damage die), isn't added again.
			const rolled = norm(damageRolls(`${entries[0]};${roll}`)[1]);
			const have = damageRolls(entries.join(';')).some((e) => norm(e) === rolled);
			if (!have && !entries.some((e) => norm(e) === roll)) entries.push(roll);
		} else {
			const k = entries.findIndex((e) => norm(e) === roll);
			if (k > 0) entries.splice(k, 1);
		}
	}
	return entries.join(';');
}

// The rolls the header's damage offers, as formulas: "+d4" is the damage
// die (the first die of the first) plus d4, so it follows the die up.
export function damageRolls(field) {
	const entries = (field ?? '').split(';').map((s) => s.trim()).filter(Boolean);
	const die = entries[0]?.match(/\d*d\d+/i)?.[0] ?? 'd6';
	return entries.map((e) => (e.startsWith('+') ? `${die}${e}` : e));
}

// The header with its damage changed: line 2 holds "…, Damage d10, …".
export function applyHeaderDamage(header, effects) {
	if (!effects.some((e) => !e.load) || !header[1]) return header;
	const out = header.slice();
	const parts = out[1].split(',').map((s) => s.trim());
	const i = parts.findIndex((p) => /^Damage\b/i.test(p));
	const now = i === -1 ? '' : parts[i].replace(/^Damage\s*/i, '');
	const next = `Damage ${applyDamage(now, effects)}`;
	if (i === -1) parts.push(next);
	else parts[i] = next;
	out[1] = parts.join(', ');
	return out;
}

// What moves add to the Base Load ("(?load+2)", LOAD_RE in choices.js).
export const loadBonus = (effects) => effects.reduce((sum, e) => sum + (e.load ?? 0), 0);

// The header with its Base Load changed by them.
export function applyHeaderLoad(header, effects) {
	const bonus = loadBonus(effects);
	if (!bonus || !header[1]) return header;
	const out = header.slice();
	out[1] = out[1].replace(
		/(\bBase\s*Load\s+)(\d+)/i,
		(_, label, n) => label + Math.max(0, +n + bonus),
	);
	return out;
}
