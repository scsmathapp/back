/** Location lookup: assets/cities.js plus cities that appear in assets/json but not in cities.js. */
import cities from '../assets/cities.js';

/** Parse "76°55'E" / "43°15'N" style coordinates into signed decimal degrees. */
export function parseDMS(s) {
	// Tolerates malformed entries in cities.js such as "78°31°W'".
	const nums = String(s).match(/\d+(\.\d+)?/g);
	const hemi = String(s).match(/[NSEW]/i);
	if (!nums || !hemi) throw new Error(`Bad coordinate: ${s}`);
	const v = +nums[0] + (+(nums[1] || 0)) / 60 + (+(nums[2] || 0)) / 3600;
	return /[SW]/i.test(hemi[0]) ? -v : v;
}

const EXTRA = {
	amsterdam: [52.37, 4.90, 'Europe/Amsterdam'],
	bad_hersfeld: [50.87, 9.71, 'Europe/Berlin'],
	chisinau: [47.01, 28.86, 'Europe/Chisinau'],
	derbent: [42.06, 48.29, 'Europe/Moscow'],
	dublin: [53.35, -6.26, 'Europe/Dublin'],
	heilbronn: [49.14, 9.22, 'Europe/Berlin'],
	helsinki: [60.17, 24.94, 'Europe/Helsinki'],
	izhevsk: [56.85, 53.20, 'Europe/Samara'],
	kaluga: [54.51, 36.26, 'Europe/Moscow'],
	kingisepp: [59.37, 28.61, 'Europe/Moscow'],
	kostroma: [57.77, 40.93, 'Europe/Moscow'],
	linkoeping: [58.41, 15.62, 'Europe/Stockholm'],
	lisbon: [38.72, -9.14, 'Europe/Lisbon'],
	navadvip: [23.41, 88.37, 'Asia/Kolkata'],
	orsk: [51.23, 58.47, 'Asia/Yekaterinburg'],
	oslo: [59.91, 10.75, 'Europe/Oslo'],
	paernu: [58.39, 24.50, 'Europe/Tallinn'],
	petropavlovsk_kamchatsky: [53.02, 158.65, 'Asia/Kamchatka'],
	petropavl: [54.87, 69.15, 'Asia/Almaty'],
	petrozavodsk: [61.79, 34.35, 'Europe/Moscow'],
	san_francisco: [37.77, -122.42, 'America/Los_Angeles'],
	saratov: [51.53, 46.03, 'Europe/Saratov'],
	tambov: [52.72, 41.45, 'Europe/Moscow'],
	tampere: [61.50, 23.76, 'Europe/Helsinki'],
	tuapse: [44.10, 39.08, 'Europe/Moscow'],
	vrindavan: [27.58, 77.70, 'Asia/Kolkata']
};

const bySlug = new Map();
for (const c of cities) {
	const loc = { slug: c.slug, name: c.name, lat: parseDMS(c.latitude), lon: parseDMS(c.longitude), tz: c.timezone };
	bySlug.set(c.slug, loc);
	bySlug.set(c.slug.replace(/-/g, '_'), loc);
}
for (const [slug, [lat, lon, tz]] of Object.entries(EXTRA)) {
	if (!bySlug.has(slug)) bySlug.set(slug, { slug, name: slug, lat, lon, tz });
}

/**
 * Clocks used by the published SCSMath calendars where they differ from today's official time (found by comparing
 * parana times, Gaurabda 538–541): Mexico still with summer time, Kazakhstan still UTC+6 (official UTC+5 since
 * March 2024), Donetsk and Luhansk on Kyiv time.
 */
export const PUBLISHED_TZ = {
	mexico_city: 'Legacy/Mexico', guadalajara: 'Legacy/Mexico', morelia: 'Legacy/Mexico', san_luis_potosi: 'Legacy/Mexico',
	veracruz: 'Legacy/Mexico', merida: 'Legacy/Mexico',
	almaty: 'Etc/GMT-6', petropavl: 'Etc/GMT-6',
	donetsk: 'Europe/Kiev', luhansk: 'Europe/Kiev'
};
/** 'official' (default): current IANA zones. 'published': the clocks of the published calendars (PUBLISHED_TZ). */
let tzMode = 'official';
export function setTimeZoneMode(mode) { tzMode = mode; }

export function getLocation(slug) {
	const loc = bySlug.get(slug) || bySlug.get(slug.replace(/_/g, '-'));
	if (!loc) throw new Error(`Unknown location: ${slug}`);
	const key = loc.slug.replace(/-/g, '_');
	return tzMode === 'published' && PUBLISHED_TZ[key] ? { ...loc, tz: PUBLISHED_TZ[key] } : loc;
}

export const allLocations = () => [...new Set(bySlug.values())];
