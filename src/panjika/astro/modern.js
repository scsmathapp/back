/**
 * Modern-almanac sunrise (side engine, for comparison only).
 * Solar position: Meeus, "Astronomical Algorithms" ch. 25 (low-precision, ~0.01°),
 * equation of time ch. 28, the same method as the NOAA solar calculator.
 * Default horizon −0.833° = upper limb (16′ semi-diameter) + 34′ standard refraction.
 */

const rad = Math.PI / 180, deg = 180 / Math.PI;
const norm360 = (x) => ((x % 360) + 360) % 360;

export function solarPosition(jdUT) {
	const T = (jdUT - 2451545.0) / 36525;
	const L0 = norm360(280.46646 + T * (36000.76983 + 0.0003032 * T));
	const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
	const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
	const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T))
		+ Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T)
		+ Math.sin(3 * M * rad) * 0.000289;
	const trueLong = L0 + C;
	const omega = 125.04 - 1934.136 * T;
	const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
	const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
	const eps = eps0 + 0.00256 * Math.cos(omega * rad);
	const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad)) * deg;
	const y = Math.tan((eps / 2) * rad) ** 2;
	const eqTimeMin = 4 * deg * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad)
		+ 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad)
		- 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
	return { declination: decl, eqTimeMin };
}

/**
 * @param {number} jd0  JD of 0h UT on the civil date
 * @param {number} lat  degrees +N
 * @param {number} lon  degrees +E
 * @param {object} [opts]
 * @param {boolean} [opts.set=false] compute sunset instead
 * @param {number} [opts.altitude=-0.833] Sun's altitude at sunrise in degrees (0 = centre, no refraction)
 */
export function sunrise(jd0, lat, lon, { altitude = -0.833, set = false } = {}) {
	let lmt = set ? 18 : 6;
	for (let i = 0; i < 5; i++) {
		const jd = jd0 + (lmt - lon / 15) / 24;
		const { declination: d, eqTimeMin } = solarPosition(jd);
		const cosH = (Math.sin(altitude * rad) - Math.sin(lat * rad) * Math.sin(d * rad))
			/ (Math.cos(lat * rad) * Math.cos(d * rad));
		if (cosH > 1 || cosH < -1) return null;
		const H = Math.acos(cosH) * deg;
		lmt = 12 - eqTimeMin / 60 + (set ? H : -H) / 15;
	}
	return { jdUT: jd0 + (lmt - lon / 15) / 24, lmtHours: lmt };
}

// ---------------------------------------------------------------- Moon (Meeus ch. 47)

/** ΔT = TT − UT in seconds (≈69 s for 2020–2030; Espenak–Meeus polynomial beyond). */
export function deltaT(jdUT) {
	const y = 2000 + (jdUT - 2451545.0) / 365.25;
	if (y >= 2005 && y < 2050) { const t = y - 2000; return 62.92 + 0.32217 * t + 0.005589 * t * t; }
	const u = (y - 1820) / 100; return -20 + 32 * u * u;
}

// [D, M, M', F, Σl coefficient ×1e-6°] — Meeus Table 47.A
const MOON_L = [
	[0,0,1,0,6288774],[2,0,-1,0,1274027],[2,0,0,0,658314],[0,0,2,0,213618],[0,1,0,0,-185116],
	[0,0,0,2,-114332],[2,0,-2,0,58793],[2,-1,-1,0,57066],[2,0,1,0,53322],[2,-1,0,0,45758],
	[0,1,-1,0,-40923],[1,0,0,0,-34720],[0,1,1,0,-30383],[2,0,0,-2,15327],[0,0,1,2,-12528],
	[0,0,1,-2,10980],[4,0,-1,0,10675],[0,0,3,0,10034],[4,0,-2,0,8548],[2,1,-1,0,-7888],
	[2,1,0,0,-6766],[1,0,-1,0,-5163],[1,1,0,0,4987],[2,-1,1,0,4036],[2,0,2,0,3994],
	[4,0,0,0,3861],[2,0,-3,0,3665],[0,1,-2,0,-2689],[2,0,-1,2,-2602],[2,-1,-2,0,2390],
	[1,0,1,0,-2348],[2,-2,0,0,2236],[0,1,2,0,-2120],[0,2,0,0,-2069],[2,-2,-1,0,2048],
	[2,0,1,-2,-1773],[2,0,0,2,-1595],[4,-1,-1,0,1215],[0,0,2,2,-1110],[3,0,-1,0,-892],
	[2,1,1,0,-810],[4,-1,-2,0,759],[0,2,-1,0,-713],[2,2,-1,0,-700],[2,1,-2,0,691],
	[2,-1,0,-2,596],[4,0,1,0,549],[0,0,4,0,537],[4,-1,0,0,520],[1,0,-2,0,-487],
	[2,1,0,-2,-399],[0,0,2,-2,-381],[1,1,1,0,351],[3,0,-2,0,-340],[4,0,-3,0,330],
	[2,-1,2,0,327],[0,2,1,0,-323],[1,1,-1,0,299],[2,0,3,0,294]
];

/** Apparent geocentric ecliptic longitude of the Moon (degrees). */
export function moonLongitude(jdUT) {
	const T = (jdUT + deltaT(jdUT) / 86400 - 2451545.0) / 36525;
	const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T + T ** 3 / 538841 - T ** 4 / 65194000;
	const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + T ** 3 / 545868 - T ** 4 / 113065000;
	const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T + T ** 3 / 24490000;
	const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + T ** 3 / 69699 - T ** 4 / 14712000;
	const F = 93.2720950 + 483202.0175233 * T - 0.0036539 * T * T - T ** 3 / 3526000 + T ** 4 / 863310000;
	const E = 1 - 0.002516 * T - 0.0000074 * T * T;
	let s = 0;
	for (const [d, m, mp, f, c] of MOON_L) {
		const k = Math.abs(m) === 1 ? E : Math.abs(m) === 2 ? E * E : 1;
		s += c * k * Math.sin((d * D + m * M + mp * Mp + f * F) * rad);
	}
	const A1 = 119.75 + 131.849 * T, A2 = 53.09 + 479264.290 * T;
	s += 3958 * Math.sin(A1 * rad) + 1962 * Math.sin((Lp - F) * rad) + 318 * Math.sin(A2 * rad);
	const omega = 125.04452 - 1934.136261 * T;
	const nutation = -0.00478 * Math.sin(omega * rad); // Δψ, main term
	return norm360(Lp + s / 1e6 + nutation);
}

/** Apparent longitude of the Sun (degrees), Meeus ch. 25, evaluated in TT. */
export function sunLongitude(jdUT) {
	const T = (jdUT + deltaT(jdUT) / 86400 - 2451545.0) / 36525;
	const L0 = 280.46646 + T * (36000.76983 + 0.0003032 * T);
	const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
	const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T))
		+ Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * rad) * 0.000289;
	const omega = 125.04 - 1934.136 * T;
	return norm360(L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad));
}

export const sunset = (jd0, lat, lon, opts = {}) => sunrise(jd0, lat, lon, { ...opts, set: true });
