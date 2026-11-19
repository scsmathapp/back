/**
 * Surya Siddhanta astronomy engine (sunrise layer).
 *
 * Source: Surya Siddhanta, tr. Ebenezer Burgess (1860).
 *   Ch. 1  — Mahayuga revolutions, civil days, elapsed time since creation (Ahargana).
 *   Ch. 2  — Sine table (jya, R = 3438), manda epicycles, true longitude,
 *            bhujantara (equation-of-centre correction to time).
 *   Ch. 3  — Ayanamsha (libration of the equinox, 600 per Mahayuga, amplitude 27°),
 *            declination (obliquity 24°), ascensional difference (chara),
 *            right ascension (lankodaya) of the ecliptic.
 *
 * Nothing here is taken from a modern ephemeris: every quantity is derived from
 * the Siddhantic constants below. The only modern piece is the civil-calendar
 * glue (Julian Day numbers and IANA time zones) in ../time.js.
 */

// ---------------------------------------------------------------- constants (Ch. 1)

export const MAHAYUGA_YEARS = 4_320_000;
export const CIVIL_DAYS_PER_MAHAYUGA = 1_577_917_828;
export const KALPA_MAHAYUGAS = 1000;

/** Revolutions per Mahayuga (SS 1.29–34). */
export const REVOLUTIONS = {
	sun: 4_320_000,
	moon: 57_753_336,
	moonApogee: 488_203,
	moonNode: 232_238, // retrograde
	equinoxLibration: 600 // SS 3.9
};

/** Revolutions per Kalpa (SS 1.41–44). */
export const KALPA_REVOLUTIONS = {
	sunApogee: 387
};

/**
 * Years from the start of planetary motion (creation) to the start of Kali Yuga:
 * 1,953,720,000 (to end of Krita) + 1,296,000 (Treta) + 864,000 (Dvapara).
 */
export const YEARS_CREATION_TO_KALI = 1_955_880_000;

/** Ujjain lies on the Siddhantic prime meridian (Lanka–Ujjain), 75°46′ E. */
export const UJJAIN_LONGITUDE = 75 + 46 / 60;

/**
 * Kali Yuga epoch: midnight at Ujjain beginning Friday 18 Feb 3102 BCE (Julian).
 * JD 588465.5 is Greenwich midnight of that date; Ujjain midnight is earlier by its longitude.
 */
export const JD_KALI_EPOCH = 588465.5 - UJJAIN_LONGITUDE / 360;

/** Obliquity of the ecliptic, SS 2.28: R sin 24° = 1397. */
export const OBLIQUITY = 24;

/** Manda epicycle peripheries in degrees: [at even quadrant ends (0°,180°), at odd (90°,270°)] (SS 2.34). */
export const MANDA_EPICYCLE = {
	sun: [14, 13 + 40 / 60],
	moon: [32, 31 + 40 / 60]
};

// ---------------------------------------------------------------- sine table (Ch. 2)

/** SS 2.15–22: 24 jyas at intervals of 3°45′, radius 3438′. */
const R = 3438;
const JYA = [0, 225, 449, 671, 890, 1105, 1315, 1520, 1719, 1910, 2093, 2267, 2431,
	2585, 2728, 2859, 2978, 3084, 3177, 3256, 3321, 3372, 3409, 3431, 3438];
const STEP = 3.75;

const norm360 = (x) => ((x % 360) + 360) % 360;
const norm180 = (x) => { const y = norm360(x); return y > 180 ? y - 360 : y; };

let useJyaTable = true;

/** Choose between the Siddhantic sine table (default) and exact trigonometry. */
export function setUseJyaTable(flag) { useJyaTable = !!flag; }

function jyaQuadrant(x) { // x in [0,90]
	const i = Math.min(Math.floor(x / STEP), 23);
	const f = (x - i * STEP) / STEP;
	return (JYA[i] + f * (JYA[i + 1] - JYA[i])) / R;
}

export function sin(deg) {
	if (!useJyaTable) return Math.sin(deg * Math.PI / 180);
	const x = norm360(deg);
	if (x <= 90) return jyaQuadrant(x);
	if (x <= 180) return jyaQuadrant(180 - x);
	if (x <= 270) return -jyaQuadrant(x - 180);
	return -jyaQuadrant(360 - x);
}

export const cos = (deg) => sin(90 - deg);

/** Inverse of sin(): returns degrees in [-90, 90]. */
export function asin(v) {
	if (!useJyaTable) return Math.asin(Math.max(-1, Math.min(1, v))) * 180 / Math.PI;
	const s = Math.sign(v);
	const r = Math.min(Math.abs(v), 1) * R;
	let i = 0;
	while (i < 23 && JYA[i + 1] < r) i++;
	const x = i * STEP + STEP * (r - JYA[i]) / (JYA[i + 1] - JYA[i]);
	return s * x;
}

/** Bhuja: the arc reduced to the first quadrant. */
const bhuja = (x) => { const y = norm360(x); return y <= 90 ? y : y <= 180 ? 180 - y : y <= 270 ? y - 180 : 360 - y; };

// ---------------------------------------------------------------- Ahargana & mean motion (Ch. 1)

/** Ahargana: civil days (with fraction) elapsed since the Kali epoch at Ujjain midnight. */
export const ahargana = (jdUT) => jdUT - JD_KALI_EPOCH;

/** Mean longitude for a body with `revs` revolutions per Mahayuga, zero at the Kali epoch. */
function meanFromKali(revs, A) {
	const r = (revs * A) / CIVIL_DAYS_PER_MAHAYUGA;
	return norm360((r - Math.floor(r)) * 360);
}

/** Longitude reckoned from creation, for slow bodies not at zero at Kali (apogees, nodes). */
function meanFromCreation(revsPerMahayuga, A) {
	const atKali = revsPerMahayuga * (YEARS_CREATION_TO_KALI / MAHAYUGA_YEARS);
	const r = atKali + (revsPerMahayuga * A) / CIVIL_DAYS_PER_MAHAYUGA;
	return norm360((r - Math.floor(r)) * 360);
}

/**
 * Bīja: constant corrections (degrees) added to mean longitudes, as traditional panjikas
 * (e.g. via the Makaranda tables) apply to the bare Surya Siddhanta. Zero = SS text as is.
 */
export const bija = { sun: 0, moon: 0, moonApogee: 0 };
export function setBija(b = {}) { Object.assign(bija, { sun: 0, moon: 0, moonApogee: 0 }, b); }

/**
 * Bīja fitted to the SCSMath calendars (assets/json, Gaurabda 538–541), whose tithis come from the
 * Madan Gupta Full Panjika (Gupta Press, Surya Siddhanta school). Fitted on parana windows:
 * Hari-vasara fraction median 0.250, Dvadashi-limited parana ends within ±10 min 68% (vs 43% unfitted).
 * Use: setBija(GUPTA_FITTED_BIJA). Replace with the panjika's actual constants if they become available.
 */
export const GUPTA_FITTED_BIJA = Object.freeze({ sun: 0, moon: -0.08, moonApogee: -2 });

/**
 * Bīja fitted to the printed Madan Gupta Full Panjika 1433 (2026–27) tables of Ekadashi, Purnima and Amavasya
 * start/end times (98 instants, data/madanGupta1433.json), together with the panjika clock correction in tithi.js.
 * Result: rms 2.2 min, 95 of 98 within 5 min (bare SS: rms 9.3 min).
 */
export const MADAN_GUPTA_BIJA = Object.freeze({ sun: 0, moon: -0.1, moonApogee: -1.75 });

export const meanSun = (A) => norm360(meanFromKali(REVOLUTIONS.sun, A) + bija.sun);
export const meanMoon = (A) => norm360(meanFromKali(REVOLUTIONS.moon, A) + bija.moon);
export const sunApogee = (A) => meanFromCreation(KALPA_REVOLUTIONS.sunApogee / KALPA_MAHAYUGAS, A); // ≈ 77°7′
export const moonApogee = (A) => norm360(meanFromCreation(REVOLUTIONS.moonApogee, A) + bija.moonApogee);
export const moonNode = (A) => norm360(-meanFromCreation(REVOLUTIONS.moonNode, A));

/** Mean daily motion in degrees. */
export const meanDailyMotion = (revs) => (360 * revs) / CIVIL_DAYS_PER_MAHAYUGA;

// ---------------------------------------------------------------- true longitude (Ch. 2)

/**
 * Manda equation (equation of centre). The epicycle shrinks linearly with |sin K|
 * from its even-quadrant value to its odd-quadrant value (SS 2.38).
 */
function mandaEquation(mean, apogee, [even, odd]) {
	const M = norm360(mean - apogee); // mean anomaly
	const p = even - (even - odd) * Math.abs(sin(M));
	return asin((p / 360) * sin(M)); // subtract from mean
}

export function trueSun(A) {
	const mean = meanSun(A);
	const eq = mandaEquation(mean, sunApogee(A), MANDA_EPICYCLE.sun);
	return { mean, equation: eq, true: norm360(mean - eq) };
}

export function trueMoon(A) {
	const mean = meanMoon(A);
	const eq = mandaEquation(mean, moonApogee(A), MANDA_EPICYCLE.moon);
	return { mean, equation: eq, true: norm360(mean - eq) };
}

// ---------------------------------------------------------------- ayanamsha, declination, RA (Ch. 3)

/**
 * SS 3.9–12: the equinox librates 600 times per Mahayuga; the bhuja of that motion × 3/10
 * is the ayanamsha (max 27°). It was zero c. 499 CE and has been additive since (Burgess).
 */
export function ayanamsha(A) {
	const x = meanFromKali(REVOLUTIONS.equinoxLibration, A);
	const amount = bhuja(x) * 0.3;
	return x >= 180 ? amount : -amount;
}

/** Declination from tropical longitude (SS 2.28). */
export const declination = (tropLong) => asin(sin(OBLIQUITY) * sin(tropLong));

/** Right ascension from tropical longitude (the lankodaya relation, SS 3.42–45). */
export function rightAscension(tropLong) {
	const d = declination(tropLong);
	const a = asin((sin(tropLong) * cos(OBLIQUITY)) / cos(d)); // [-90, 90]
	const l = norm360(tropLong);
	if (l <= 90) return a;
	if (l <= 270) return 180 - a;
	return 360 + a;
}

/**
 * Ascensional difference (chara), SS 2.61: R sin chara = kshitijya × R / dyujya,
 * kshitijya = R sin δ × palabha / 12 with palabha = 12 tan φ.
 * Returns degrees, or ±Infinity if the Sun does not rise/set.
 */
export function chara(latitude, decl) {
	const v = (sin(latitude) / cos(latitude)) * (sin(decl) / cos(decl));
	if (v >= 1) return Infinity;
	if (v <= -1) return -Infinity;
	return asin(v);
}

// ---------------------------------------------------------------- sunrise

/**
 * Solar state at a moment.
 * eqTimeDeg = bhujantara (+ udayantara when enabled): apparent − mean time, in degrees.
 */
export function solarState(jdUT, { udayantara = true } = {}) {
	const A = ahargana(jdUT);
	const sun = trueSun(A);
	const ayan = ayanamsha(A);
	const trop = norm360(sun.true + ayan);
	const decl = declination(trop);
	const bhujantara = sun.equation; // mean − true longitude
	const uday = udayantara ? norm180(trop - rightAscension(trop)) : 0;
	return { A, sun, ayanamsha: ayan, tropical: trop, declination: decl, eqTimeDeg: bhujantara + uday };
}

/**
 * Sunrise for a civil date at a place, entirely from Surya Siddhanta.
 *
 * @param {number} jd0     JD of 0h UT on the civil date
 * @param {number} lat     latitude in degrees (+N)
 * @param {number} lon     longitude in degrees (+E)
 * @param {object} [opts]
 * @param {boolean} [opts.udayantara=true]  include reduction to the equator (Bhaskara II's
 *        refinement, derived from SS Ch. 3 right ascensions). false = SS text alone
 *        (mean sunrise ± chara ± bhujantara).
 * @param {boolean} [opts.set=false] compute sunset instead
 * @param {number} [opts.altitude=0] Sun's altitude at rising in degrees. 0 = SS (centre of disc, no refraction).
 *        −0.833 = upper limb + standard refraction (modern horizon convention; test option, not Siddhantic).
 * @returns {{jdUT:number, lmtHours:number, declination:number, chara:number, ahargana:number}|null}
 */
export function sunrise(jd0, lat, lon, opts = {}) {
	const lonHours = lon / 15;
	const set = !!opts.set;
	const alt = +opts.altitude || 0;
	let lmt = set ? 18 : 6; // start at mean sunrise / sunset
	let state, ch;
	for (let i = 0; i < 4; i++) {
		const jd = jd0 + (lmt - lonHours) / 24;
		state = solarState(jd, opts);
		ch = chara(lat, state.declination);
		if (!Number.isFinite(ch)) return null; // polar day / night
		// Sun's daily motion in right ascension converts sidereal arc to civil time.
		const next = solarState(jd + 1, opts);
		const dRA = norm180(rightAscension(next.tropical) - rightAscension(state.tropical));
		let halfDayDeg = 90 + ch; // hour angle at sunrise (SS: centre of disc on the horizon)
		if (alt) {
			// General hour angle for altitude h: cos H = (sin h − sin φ sin δ) / (cos φ cos δ); reduces to 90° + chara at h = 0.
			const cosH = (sin(alt) - sin(lat) * sin(state.declination)) / (cos(lat) * cos(state.declination));
			if (cosH <= -1 || cosH >= 1) return null;
			halfDayDeg = 90 - asin(cosH);
		}
		const halfDayHours = (halfDayDeg / (360 + Math.abs(dRA))) * 24;
		lmt = 12 - state.eqTimeDeg / 15 + (set ? halfDayHours : -halfDayHours);
	}
	return {
		jdUT: jd0 + (lmt - lonHours) / 24,
		lmtHours: lmt,
		declination: state.declination,
		chara: ch,
		ahargana: state.A
	};
}

export const sunset = (jd0, lat, lon, opts = {}) => sunrise(jd0, lat, lon, { ...opts, set: true });
