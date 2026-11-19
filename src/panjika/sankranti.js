/**
 * Sankranti (Sun entering a sidereal sign) and the first day of the solar month, Bengal rule,
 * as printed in the Madan Gupta Full Panjika (checked on all 12 months of 1433).
 *
 *   The sankranti instant is the SS instant on the panjika clock (tithi.js clockShift).
 *   The Bengali day runs from sunrise to sunrise (Nabadwip). The month starts on the next day, unless the sankranti
 *   falls in or after the "two-danda midnight" (dvidanda-vishishta madhyaratri: 1 danda = 24 min either side of
 *   the middle of the night between sunset and sunrise); then it starts the day after next.
 *   (1433: Bhadra sankranti 17 Aug 23:29, Ashvin 17 Sep 23:48, both in that window: months start 19 Aug and 19 Sep.)
 */
import * as SS from './astro/suryaSiddhanta.js';
import { PANJIKA_REF as NAB, clockShift } from './tithi.js';
import { sunSidereal } from './masa.js';
import { jdFromISO, jdToDate } from './time.js';

const DANDA = 24 / 1440;
const istISO = (jd) => jdToDate(jd + NAB.utcOffsetHours / 24).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const rise = (iso) => SS.sunrise(jdFromISO(iso), NAB.lat, NAB.lon).jdUT;
const set = (iso) => SS.sunset(jdFromISO(iso), NAB.lat, NAB.lon).jdUT;

/** Panjika-clock instant (JD UT) at which the Sun enters sidereal sign `rashi` (0 = Mesha), first after jdFrom. */
export function sankranti(rashi, jdFrom) {
	const target = rashi * 30;
	const f = (t) => ((sunSidereal(t) - target + 540) % 360) - 180;
	let a = jdFrom, b = jdFrom;
	while (f(b) >= 0) b += 5; // move before the crossing if needed
	a = b; while (f(b) < 0) { a = b; b += 5; }
	for (let i = 0; i < 60; i++) { const m = (a + b) / 2; f(m) < 0 ? (a = m) : (b = m); }
	return b + clockShift(b);
}

/** First day (ISO, Nabadwip civil date) of the solar month that begins with this sankranti instant. */
export function monthStartAfter(jd) {
	let day = istISO(jd);
	if (jd < rise(day)) day = addDays(day, -1); // Bengali day = sunrise to sunrise
	const midnight = (set(day) + rise(addDays(day, 1))) / 2;
	return addDays(day, jd < midnight - DANDA ? 1 : 2);
}

/** First day of the solar month of `rashi` that starts in or after `fromISO` (search window ~1 year). */
export function solarMonthStart(rashi, fromISO) {
	const jd = sankranti(rashi, jdFromISO(fromISO) - 3);
	return { sankranti: jd, start: monthStartAfter(jd) };
}
