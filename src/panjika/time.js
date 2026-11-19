/** Civil-calendar glue: Julian Day numbers and IANA time-zone offsets. */

/** JD at 0h UT of a Gregorian date. */
export function jdFromDate(y, m, d) {
	if (m <= 2) { y -= 1; m += 12; }
	const a = Math.floor(y / 100);
	const b = 2 - a + Math.floor(a / 4);
	return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524.5;
}

export const jdFromISO = (iso) => { const [y, m, d] = iso.split('-').map(Number); return jdFromDate(y, m, d); };

export const jdToDate = (jd) => new Date((jd - 2440587.5) * 86400000);

const fmtCache = new Map();
function formatter(tz) {
	if (!fmtCache.has(tz)) {
		fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
			timeZone: tz, hourCycle: 'h23',
			year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
		}));
	}
	return fmtCache.get(tz);
}

/**
 * Zones no longer in the IANA database that the published calendars still use.
 * 'Legacy/Mexico': UTC−6 with the summer time Mexico abolished in Oct 2022 (UTC−5 from the first Sunday of April
 * to the last Sunday of October, 02:00 local).
 */
const nthSunday = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)); const first = 1 + ((7 - d.getUTCDay()) % 7); return first + 7 * (n - 1); };
const lastSunday = (y, m) => { const last = new Date(Date.UTC(y, m + 1, 0)); return last.getUTCDate() - last.getUTCDay(); };
const LEGACY = {
	'Legacy/Mexico': (date) => {
		const y = date.getUTCFullYear();
		const start = Date.UTC(y, 3, nthSunday(y, 3, 1), 2 + 6); // 02:00 CST
		const end = Date.UTC(y, 9, lastSunday(y, 9), 2 + 5); // 02:00 CDT
		return date.getTime() >= start && date.getTime() < end ? -300 : -360;
	}
};

/** Offset of `tz` from UTC in minutes at the instant `date`. */
export function tzOffsetMinutes(tz, date) {
	if (LEGACY[tz]) return LEGACY[tz](date);
	const p = Object.fromEntries(formatter(tz).formatToParts(date).map((x) => [x.type, x.value]));
	const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
	return Math.round((asUTC - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Local clock time in `tz` for a JD (UT), as fractional hours since local midnight of `iso` date. */
export function localHours(jdUT, tz, jd0Local) {
	const date = jdToDate(jdUT);
	const off = tzOffsetMinutes(tz, date);
	return (jdUT - jd0Local) * 24 + off / 60;
}

export function hhmmss(hours) {
	const s = Math.round(hours * 3600);
	const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
	return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}
