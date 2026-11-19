/**
 * Tithi (lunar day) computation. Engines:
 *   'ss'     — Surya Siddhanta, exact instant of each 12° crossing
 *   'gupta'  — Surya Siddhanta worked the traditional Bengali-panjika way: true Sun/Moon and their
 *              daily motion (spashta gati) at Nabadwip sunrise, tithi ends projected linearly from there
 *   'modern' — Meeus (Drik), comparison only
 */
import * as ss from './astro/suryaSiddhanta.js';
import * as modern from './astro/modern.js';

/** Reference place of the traditional panjika. */
export const PANJIKA_REF = { lat: 23 + 25 / 60, lon: 88 + 22 / 60, utcOffsetHours: 5.5 }; // Nabadwip

/** 'instant' = SS spashta gati at sunrise (traditional); 'daily' = actual motion to next sunrise. */
let guptaMotion = 'instant';
export function setGuptaMotion(m) { guptaMotion = m; refCache.clear(); }

const ssElong = (jd) => { const A = ss.ahargana(jd); return ((ss.trueMoon(A).true - ss.trueSun(A).true) % 360 + 360) % 360; };

/**
 * Panjika clock correction for the 'ss' engine. The printed Madan Gupta tithi times differ from the exact SS
 * instants by a term shaped like the equation of time: printed ≈ SS + kb·bhujantara + ku·udayantara
 * (bhujantara, udayantara in minutes of time, as in the SS sunrise). Fitted on the 1433 tables:
 * kb 0.8, ku −0.9 (with MADAN_GUPTA_BIJA). Set both to 0 for the exact SS instant.
 */
export const panjikaClock = { bhujantara: 0.8, udayantara: -0.9 };
export function setPanjikaClock(c = {}) { Object.assign(panjikaClock, { bhujantara: 0, udayantara: 0 }, c); }
/** Clock shift (days) at an instant: printed time − exact SS time. */
export function clockShift(jd) {
	if (!panjikaClock.bhujantara && !panjikaClock.udayantara) return 0;
	const s = ss.solarState(jd);
	const b = s.sun.equation * 4, u = (s.eqTimeDeg - s.sun.equation) * 4;
	return (panjikaClock.bhujantara * b + panjikaClock.udayantara * u) / 1440;
}
/** Elongation on the panjika clock: the SS value at the instant the printed clock calls jd. */
const ssElongClock = (jd) => ssElong(jd - clockShift(jd));
const refCache = new Map();
/** Nabadwip SS sunrise of civil day n (JD of 0h UT), with elongation and its daily rate there. */
function refDay(jd0) {
	if (!refCache.has(jd0)) {
		const S = ss.sunrise(jd0, PANJIKA_REF.lat, PANJIKA_REF.lon).jdUT;
		const E = ssElong(S);
		let v;
		if (guptaMotion === 'daily') {
			const S1 = ss.sunrise(jd0 + 1, PANJIKA_REF.lat, PANJIKA_REF.lon).jdUT;
			v = (((ssElong(S1) - E) % 360) + 360) % 360 / (S1 - S);
		} else {
			const h = 0.01; v = ((((ssElong(S + h) - ssElong(S - h)) % 360) + 540) % 360 - 180) / (2 * h);
		}
		refCache.set(jd0, { S, E, v });
		if (refCache.size > 20000) refCache.clear();
	}
	return refCache.get(jd0);
}
function guptaElong(jd) {
	let jd0 = Math.floor(jd + PANJIKA_REF.utcOffsetHours / 24 - 0.5) + 0.5; // Nabadwip civil date
	let r = refDay(jd0);
	if (jd < r.S) r = refDay(jd0 - 1);
	return (((r.E + r.v * (jd - r.S)) % 360) + 360) % 360;
}

export const TITHI_NAMES = ['Pratipad', 'Dvitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami',
	'Ashtami', 'Navami', 'Dashami', 'Ekadashi', 'Dvadashi', 'Trayodashi', 'Chaturdashi', 'Purnima'];

/** Moon − Sun in degrees [0, 360). Ayanamsha cancels, so sidereal vs tropical does not matter. */
export function elongation(jdUT, engine = 'ss') {
	let d;
	if (engine === 'modern') d = modern.moonLongitude(jdUT) - modern.sunLongitude(jdUT);
	else if (engine === 'gupta') d = guptaElong(jdUT);
	else d = ssElongClock(jdUT);
	return ((d % 360) + 360) % 360;
}

/** Tithi index 0–29 (0 = Shukla Pratipad, 14 = Purnima, 29 = Amavasya). */
export const tithiAt = (jdUT, engine) => Math.floor(elongation(jdUT, engine) / 12);

export function tithiName(i) {
	if (i === 29) return 'Amavasya';
	return (i < 15 ? 'Shukla ' : 'Krishna ') + TITHI_NAMES[i % 15];
}

/** JD (UT) at which tithi index `i` ends, searching from jdStart (must be inside or before it). */
export function tithiEnd(i, jdStart, engine = 'ss') {
	const target = ((i + 1) % 30) * 12;
	const gap = (jd) => ((elongation(jd, engine) - target + 540) % 360) - 180; // <0 before end
	let a = jdStart, b = jdStart;
	while (gap(b) < 0) { a = b; b += 0.25; }
	for (let k = 0; k < 50; k++) { const m = (a + b) / 2; gap(m) < 0 ? (a = m) : (b = m); }
	return b;
}

/** All tithi transitions in [jdFrom, jdTo). */
export function tithiTransitions(jdFrom, jdTo, engine = 'ss') {
	const out = [];
	let jd = jdFrom;
	while (jd < jdTo) {
		const i = tithiAt(jd, engine);
		const end = tithiEnd(i, jd, engine);
		if (end >= jdTo) break;
		out.push({ tithi: i, name: tithiName(i), endJD: end });
		jd = end + 1e-6;
	}
	return out;
}
