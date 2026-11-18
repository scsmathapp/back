/** Public API: Surya Siddhanta sunrise in local clock time for a city and date. */
import { sunrise as ssSunrise } from './astro/suryaSiddhanta.js';
import { sunrise as modernSunrise } from './astro/modern.js'; // comparison only
import { jdFromISO, localHours, hhmmss } from './time.js';
import { getLocation } from './locations.js';

/**
 * @param {string} iso   civil date "YYYY-MM-DD" (local to the city)
 * @param {string|{lat:number, lon:number, tz:string}} place  slug from cities, or coordinates
 * @param {object} [opts] passed to the SS engine ({ udayantara })
 */
export function getSunrise(iso, place, opts = {}) {
	const loc = typeof place === 'string' ? getLocation(place) : place;
	const jd0 = jdFromISO(iso);
	const r = opts.engine === 'modern'
		? modernSunrise(jd0, loc.lat, loc.lon, opts)
		: ssSunrise(jd0, loc.lat, loc.lon, opts);
	if (!r) return null;
	const hours = localHours(r.jdUT, loc.tz, jd0);
	return { date: iso, place: loc.slug ?? null, hours, time: hhmmss(hours), jdUT: r.jdUT, declination: r.declination, chara: r.chara };
}
