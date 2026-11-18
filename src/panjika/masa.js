/**
 * Lunar months (masa) from Surya Siddhanta, named the Gaudiya way.
 *
 * Amanta month = new moon to new moon. It is named after the sidereal sign the Sun is in at its starting
 * new moon, plus one (new moon in Meena → Chaitra). A month with no sankranti (Sun stays in one sign)
 * is adhika and takes the next month's name.
 *
 * Gaudiya months run full moon to full moon (Krishna paksha, then Gaura paksha):
 *   Gaura paksha of amanta month M   → Gaudiya month of M
 *   Krishna paksha of amanta month M → Gaudiya month of the following amanta month
 * With an adhika month A (as in Gaurabda 538, matching the published data):
 *   Krishna paksha before A → "<name> (1st half)"; A itself (both pakshas) → Purushottam;
 *   Gaura paksha after A → "<name> (2nd half)".
 */
import * as ss from './astro/suryaSiddhanta.js';
import { elongation } from './tithi.js';

/** Gaudiya names for amanta Chaitra … Phalguna. */
export const GAUDIYA_MASAS = ['Vishnu', 'Madhusudan', 'Trivikram', 'Vaman', 'Sridhar', 'Hrishikesh',
	'Padmanabha', 'Damodar', 'Keshava', 'Narayana', 'Madhava', 'Govinda'];

const norm360 = (x) => ((x % 360) + 360) % 360;
/** Sidereal (nirayana) true longitude of the Sun, SS. */
export const sunSidereal = (jd) => ss.trueSun(ss.ahargana(jd)).true;
export const rashiAt = (jd) => Math.floor(sunSidereal(jd) / 30);

/** JD of the new moon (elongation 0) at or before jd. */
export function newMoonBefore(jd) {
	// step back to bracket the conjunction, then bisect on elongation
	let b = jd, a = jd - norm360(elongation(jd, 'ss')) / 11 - 0.5; // relative motion ≥ ~11°/day
	while (norm360(elongation(a, 'ss')) < 300 && norm360(elongation(a, 'ss')) > 0.5) a -= 0.5;
	const past = (x) => norm360(elongation(x, 'ss')) < 180; // after conjunction
	if (past(a)) a -= 2;
	for (let i = 0; i < 50; i++) { const m = (a + b) / 2; past(m) ? (b = m) : (a = m); }
	return b;
}
const monthCache = new Map();
/** Amanta month containing jd: { start, end, index (0 = Chaitra), adhika }. */
export function amantaMonth(jd) {
	const start = newMoonBefore(jd);
	const key = start.toFixed(4);
	if (monthCache.has(key)) return monthCache.get(key);
	const end = newMoonBefore(start + 31);
	const r0 = rashiAt(start), r1 = rashiAt(end);
	const m = { start, end, index: (r0 + 1) % 12, adhika: r0 === r1 };
	monthCache.set(key, m);
	return m;
}

/**
 * Gaudiya month at instant jd.
 * @returns {{ masa: string, paksha: 'Gaura'|'Krishna', half?: 1|2, adhika?: true, title: string }}
 */
export function gaudiyaMonth(jd) {
	const M = amantaMonth(jd);
	const shukla = norm360(elongation(jd, 'ss')) < 180;
	if (M.adhika) return { masa: 'Purushottam', paksha: shukla ? 'Gaura' : 'Krishna', adhika: true, title: 'Purushottam' };
	if (shukla) {
		const prev = amantaMonth(M.start - 1);
		const masa = GAUDIYA_MASAS[M.index];
		return prev.adhika ? { masa, paksha: 'Gaura', half: 2, title: `${masa} (2nd half)` } : { masa, paksha: 'Gaura', title: masa };
	}
	const next = amantaMonth(M.end + 1);
	const masa = GAUDIYA_MASAS[next.index];
	return next.adhika ? { masa, paksha: 'Krishna', half: 1, title: `${masa} (1st half)` } : { masa, paksha: 'Krishna', title: masa };
}
