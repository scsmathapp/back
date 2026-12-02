/**
 * Ekadashi module: fast day and parana for each Ekadashi at a place, by the Hari Bhakti Vilasa rules
 * as applied in the SCSMath calendars.
 *
 * Astronomy: Surya Siddhanta tithis (with bīja) and SS sunrise at the place (project decision).
 *
 * Decision order for each paksha:
 *   1. Unmilani       Ekadashi covers two sunrises                 → fast on the second Ekadashi day
 *   2. Vyanjuli       Dvadashi covers two sunrises                 → fast on the first Dvadashi day
 *   3. Trisprisha     Dvadashi contains no sunrise                 → fast on the day containing Dvadashi
 *   4. Pakshavardhini Purnima / Amavasya covers two sunrises       → fast on the Dvadashi day
 *   5. Jaya, Vijaya, Jayanti (Papanashini off by default): Shukla paksha, nakshatra Punarvasu, Shravana, Rohini
 *                     (Pushya) at the Ekadashi-day sunrise and still at the start of Dvadashi → fast on the Dvadashi day
 *   6. Kshaya         Ekadashi covers no sunrise                   → fast on the day after it starts
 *   7. Viddha         Dashami present at Arunodaya (96 min before sunrise) → fast on the next day
 *   8. Otherwise      fast on the day Ekadashi is at sunrise
 *   Kamada (Vishnu Gaura) skips 1–5: Gaura Dvadashi is Srila Govinda Maharaj's disappearance day
 * Parana is on the day after the fast:
 *   start = sunrise, or the end of Hari-vasara (first ¼ of Dvadashi) if later
 *   end   = end of Dvadashi or end of the first ⅓ of daytime, whichever is earlier
 *           (first ⅓ of daytime when Dvadashi has already ended)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as SS from './astro/suryaSiddhanta.js';
import * as MOD from './astro/modern.js';
import { tithiTransitions, clockShift } from './tithi.js';
import { gaudiyaMonth } from './masa.js';
import { jdFromISO, jdToDate, tzOffsetMinutes } from './time.js';
import { getLocation } from './locations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EKADASHI_NAMES = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/ekadashi.json'), 'utf8'));

const ARUNODAYA_MIN = 96;
/**
 * Nakshatra Mahadvadashis: Punarvasu → Jaya, Shravana → Vijaya, Rohini → Jayanti, Pushya → Papanashini.
 * Only Jayanti is on by default: it is the only nakshatra Mahadvadashi in the published calendars
 * (Gaurabda 538–541: once, 2024-01-22). Jaya, Vijaya and Papanashini candidates were all published as
 * ordinary Ekadashis. Pass opts.nakshatraMahadvadashi to override. Rule to be confirmed by the publisher.
 */
export const NAKSHATRA_MD_ALL = { 6: 'Jaya', 21: 'Vijaya', 3: 'Jayanti', 7: 'Papanashini' };
const NAKSHATRA_MD_DEFAULT = ['Jayanti'];
export const MD_LABEL = { unmilani: 'Unmilani', vyanjuli: 'Vyanjuli', trisprisha: 'Trisprisha', pakshavardhini: 'Paksha Varddhini' };

/** Sidereal nakshatra index (0 = Ashvini) of the SS Moon, on the panjika clock (as tithis). */
export const nakshatraAt = (jd) => Math.floor(SS.trueMoon(SS.ahargana(jd - clockShift(jd))).true / (360 / 27));
const SHRAVANA = 21;
/** End of the nakshatra current at jd (minute precision). */
function nakshatraEnd(jd) {
	const n = nakshatraAt(jd);
	let a = jd, b = jd;
	while (nakshatraAt(b) === n) { a = b; b += 1 / 24; }
	for (let i = 0; i < 20; i++) { const m = (a + b) / 2; nakshatraAt(m) === n ? (a = m) : (b = m); }
	return b;
}

// ---------------------------------------------------------------- civil-day helpers for a place

function place(p) { return typeof p === 'string' ? getLocation(p) : p; }

/** Local civil date (ISO) of an instant. */
function localISO(jd, tz) {
	const d = jdToDate(jd);
	return new Date(d.getTime() + tzOffsetMinutes(tz, d) * 60000).toISOString().slice(0, 10);
}
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** Local clock minutes after local midnight of `iso` for an instant. */
function clockMinutes(jd, tz, iso) {
	return (jd - jdFromISO(iso)) * 1440 + tzOffsetMinutes(tz, jdToDate(jd));
}
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

function makeSun(loc, engine) {
	const E = engine === 'modern' ? MOD : SS;
	const cache = new Map();
	return (iso, set = false) => {
		const k = iso + set;
		if (!cache.has(k)) {
			const r = (set ? E.sunset : E.sunrise)(jdFromISO(iso), loc.lat, loc.lon);
			cache.set(k, r ? r.jdUT : null);
		}
		return cache.get(k);
	};
}

// ---------------------------------------------------------------- main

/**
 * All Ekadashis whose Ekadashi tithi starts in [fromISO, toISO] at a place.
 * @param {string|object} where  city slug or { lat, lon, tz }
 * @param {object} [opts] { sunrise: 'ss'|'modern', bija, nakshatraMahadvadashi: ['Jaya','Vijaya','Jayanti'] }
 */
export function computeEkadashis(where, fromISO, toISO, opts = {}) {
	const loc = place(where);
	SS.setBija(opts.bija ?? SS.MADAN_GUPTA_BIJA);
	const enabledNak = opts.nakshatraMahadvadashi ?? NAKSHATRA_MD_DEFAULT;
	const sunrise = makeSun(loc, opts.sunrise || 'ss');
	const sunset = (iso) => sunrise(iso, true);
	const tr = tithiTransitions(jdFromISO(fromISO) - 20, jdFromISO(toISO) + 20, 'ss');
	// tithi intervals: tr[k] ends tithi tr[k].tithi at tr[k].endJD; it started at tr[k-1].endJD
	const iv = tr.slice(1).map((x, k) => ({ tithi: x.tithi, start: tr[k].endJD, end: x.endJD }));
	const find = (tithi, after) => iv.find((x) => x.tithi === tithi && x.end > after);

	/** Civil days (ISO) whose sunrise falls inside [a, b). */
	const sunrisesIn = (a, b) => {
		const out = [];
		for (let iso = addDays(localISO(a, loc.tz), -1); jdFromISO(iso) < b + 1; iso = addDays(iso, 1)) {
			const s = sunrise(iso);
			if (s != null && s >= a && s < b) out.push(iso);
		}
		return out;
	};
	/** First civil day whose sunrise is at or after jd. */
	const firstDayAfter = (jd) => { let iso = addDays(localISO(jd, loc.tz), -1); while (sunrise(iso) < jd) iso = addDays(iso, 1); return iso; };

	const results = [];
	for (const E of iv.filter((x) => x.tithi % 15 === 10)) {
		if (localISO(E.start, loc.tz) < fromISO || localISO(E.start, loc.tz) > toISO) continue;
		const shukla = E.tithi < 15;
		const D = find(E.tithi - 1, E.start - 2); // Dashami
		const W = find(E.tithi + 1, E.start); // Dvadashi
		const T = find(E.tithi + 2, E.start); // Trayodashi
		const P = find(shukla ? 14 : 29, E.start); // Purnima / Amavasya ending this paksha

		const ekDays = sunrisesIn(E.start, E.end);
		const dvDays = sunrisesIn(W.start, W.end);
		const pDays = sunrisesIn(P.start, P.end);
		const day1 = ekDays[0] ?? null;
		const arunodaya = (iso) => sunrise(iso) - ARUNODAYA_MIN / 1440;

		let type = 'normal', fast, noFast = null, noFastReason = null;
		// Trisprisha: Dvadashi contains no sunrise, so one sunrise-to-sunrise day touches Ekadashi, Dvadashi and
		// Trayodashi. Fast on that day. (Gaurabda 538, 539, 541: 616 published cases agree. The Gaurabda 540
		// calendars put the fast on the next day in 114 cases; treated as a one-year exception.)
		const trisprishaDay = dvDays.length === 0 ? addDays(firstDayAfter(W.start), -1) : null;
		// Nakshatra Mahadvadashi (provisional rule, fitted to the published data: one Jayanti in Gaurabda 538–541):
		// Shukla paksha, the nakshatra is present at the sunrise of the Ekadashi day and still present when Dvadashi begins.
		const nakDay = shukla && day1 && dvDays.length ? dvDays[0] : null;
		const nakId = nakDay != null ? nakshatraAt(sunrise(day1)) : null;
		const nakName = NAKSHATRA_MD_ALL[nakId];
		const nak = nakDay != null && nakName && enabledNak.includes(nakName) && nakshatraAt(W.start) === nakId ? nakName : null;

		const masa = gaudiyaMonth((E.start + E.end) / 2);
		const named = EKADASHI_NAMES.find((n) => n.masa === masa.masa && n.paksha === masa.paksha);
		// Kamada (Vishnu Gaura): the next day (Gaura Dvadashi) is Srila Govinda Maharaj's disappearance, so the fast
		// stays on Ekadashi with parana on Dvadashi even in a Mahadvadashi year (valakhilya.github.io/b_a_dandi/posts/gvc;
		// published 2023–2025 agree).
		const noMahadvadashi = /^Kamada/.test(named?.en ?? '');

		if (noMahadvadashi) { /* skip the Mahadvadashi rules */ }
		else if (ekDays.length >= 2) { type = 'unmilani'; fast = ekDays[1]; }
		else if (dvDays.length >= 2) { type = 'vyanjuli'; fast = dvDays[0]; }
		else if (trisprishaDay) { type = 'trisprisha'; fast = trisprishaDay; }
		else if (pDays.length >= 2 && dvDays.length) { type = 'pakshavardhini'; fast = dvDays[0]; }
		else if (nak) { type = nak.toLowerCase(); fast = nakDay; }
		if (fast) { /* Mahadvadashi */ }
		else if (!day1) { type = 'kshaya'; fast = firstDayAfter(E.start); }
		else if (arunodaya(day1) < E.start) { type = 'viddha'; fast = addDays(day1, 1); noFast = day1; noFastReason = 'dashami viddha at dawn'; }
		else fast = day1;

		const mahadvadashi = !['normal', 'kshaya', 'viddha'].includes(type);
		if (mahadvadashi && day1 && day1 !== fast) { noFast = day1; noFastReason = 'next day is mahadvadashi'; }

		// Parana on the next day.
		const pd = addDays(fast, 1);
		const sr = sunrise(pd), st = sunset(pd);
		const third = sr + (st - sr) / 3;
		let start = sr, end = third;
		if (sr < W.end) { // Dvadashi at sunrise (or not yet begun, e.g. Unmilani): parana after Hari-vasara, within Dvadashi
			start = Math.max(sr, W.start + (W.end - W.start) / 4);
			// Hari-vasara lasting beyond the first third of daytime: parana until sunset (published Nabadwip 2023-12-09, 2025-11-16)
			end = start >= third ? Math.min(W.end, st) : Math.min(W.end, third);
			// Kamada: the parana falls on Govinda Maharaj's festival day. When Hari-vasara runs past the first third,
			// the published calendars give sunrise to the first third instead (2023-04-02 in all such cities).
			if (noMahadvadashi && start >= third) { start = sr; end = Math.min(W.end, third); }
		}
		// Vishnu-shrinkhala-yoga (Parshva / Vamana Dvadashi), provisional rule fitted to the published calendars:
		// Shravana nakshatra joins Ekadashi and Dvadashi, and is present at the sunrise of the fast day (with Ekadashi)
		// or at the sunrise of the parana day (with Dvadashi). Fits Gaurabda 541 in all 114 cities and 539 in all;
		// 540 misses 4 far-eastern cities, 538 differs in ~27 cities (rule to be confirmed by the publisher).
		let shrinkhala = false;
		if (/^Parshva/.test(named?.en ?? '')) {
			const s1 = sunrise(fast);
			const shrAt = (jd) => nakshatraAt(jd) === SHRAVANA;
			const withEk = shrAt(E.end - 1 / 1440) || shrAt(Math.max(E.start, s1)); // Shravana during Ekadashi
			const withDv = shrAt(E.end + 1 / 1440); // and still at the start of Dvadashi
			shrinkhala = withEk && withDv && ((shrAt(s1) && s1 < E.end) || (shrAt(sr) && sr < W.end));
			// Paran (valakhilya.github.io/b_a_dandi/posts/gvc): when Shravana and Dvadashi are both at the parana sunrise,
			// break after the shorter of the two ends, before the longer. The publisher keeps the usual purvahna limit
			// (until sunset when the start is already past it). Parshva parana within 3 min: 374 of 413 (before: 365).
			if (shrinkhala && shrAt(sr) && sr < W.end) {
				const ne = nakshatraEnd(sr), lo = Math.min(ne, W.end), hi = Math.max(ne, W.end);
				start = Math.max(start, lo);
				end = start < third ? Math.min(third, hi) : Math.min(hi, st);
			}
		}

		results.push({
			name: named?.en ?? `${masa.masa} ${masa.paksha} Ekadashi`,
			ru: named?.ru ?? null,
			masa: masa.title, paksha: masa.paksha,
			type, ...(shrinkhala ? { yoga: 'Vishnu-shrinkhala-yoga' } : {}), ...(mahadvadashi ? { mahadvadashi: `${MD_LABEL[type] ?? nak} Mahadvadashi` } : {}),
			fastDate: fast,
			...(noFast ? { noFast: { date: noFast, reason: noFastReason } } : {}),
			parana: { date: pd, start: hhmm(clockMinutes(start, loc.tz, pd)), end: hhmm(clockMinutes(end, loc.tz, pd)),
				startMin: clockMinutes(start, loc.tz, pd), endMin: clockMinutes(end, loc.tz, pd) },
			tithi: { ekadashiStart: E.start, ekadashiEnd: E.end, dvadashiEnd: W.end }
		});
	}
	return results;
}
