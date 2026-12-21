/**
 * Build the client calendar files (client/src/assets/calendar/location-<city_id>.js) for one Gaurabda from the
 * published city calendars (assets/json/<slug>_<gaurabda>.json), with event names and links from the
 * catalogue (data/events.json), in the client's format:
 *   { "<date>": { "lunar-day": "<masa> <tithi>", events: [{ name, link?, img? }], ekadashi?: { name }, special?: { name }, img? } }
 *
 * Compared with the old converter (controller/city.controller.js) it keeps every event of a line (the old one
 * stopped at the parana sentence), does not split names such as "Srila B.S. Govinda", gives each event its own
 * link (the catalogue's, which fixes the broken links of the published files) and the current wording, and
 * adds events added by hand to the catalogue (manual) on their computed Nabadwip date.
 *
 * Usage: node src/panjika/tools/buildClientCalendar.js [--gaurabda=541] [--out=D:/Dev/Webstorm/SCSMath/client/src/assets/calendar]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import cities from '../../assets/cities.js';
import { splitSentences, eventKey, applyAliases, EKADASHI_NAME, COMPUTED_PREFIX } from './eventText.js';
import { computeFestivals } from '../festivals.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const GAURABDA = +arg('gaurabda', 541);
const OUT = arg('out', path.resolve(__dirname, '../../../../client/src/assets/calendar'));
const SRC = path.resolve(__dirname, '../../assets/json');
const EVENTS = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/events.json'), 'utf8'));
const TEXT = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/calendarText.json'), 'utf8'));

const byKey = new Map();
for (const ev of EVENTS) for (const t of [ev.en, ...(ev.otherWordings || [])]) byKey.set(eventKey(applyAliases(t)), ev);

/** Pictures shown for an event (as in the old converter): image id → text in the event name. */
const IMAGES = {
	GovindaMhj: 'Sundar Govinda', SwamiMhj: 'Bhaktivedanta', SridharMhj: 'Raksak Sridhar', SaraswatiMhj: 'Siddhanta Saraswati',
	GauraKisoraMhj: 'Paramahamsa Sri Srila Gaura Kishor', BhaktivinodaThakur: 'Sachchidananda Bhakti Vinod',
	JagannathMhj: 'Srila Jagannath Das Babaji', SriBalaram: 'Sri Baladev', SriKrishna: 'Janmashtami', SriRadha: 'Radhashtami',
	SriGaura: 'Gaura Purnima', SriNitai: 'Sri Nityananda Prabhu'
};

/** Links of a published line, by the text they cover. */
function lineLinks(html) {
	const out = [];
	for (const m of (html || '').matchAll(/<a\s[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) out.push({ href: m[1], text: m[2].replace(/<[^>]+>/g, '').trim() });
	return out;
}

function buildDay(src) {
	const day = { 'lunar-day': `${src['en-masa-title']} ${src['en-tithi-title']}`.replace('Tririya', 'Tritiya'), events: [] };
	const links = lineLinks(src['en-line']);
	const last = () => day.events[day.events.length - 1];
	const special = [];
	const parts = [];
	for (const raw of splitSentences(src['en-line'])) {
		const pre = raw.match(COMPUTED_PREFIX); // "Fast today (in X), because ekadashi was short (kshaya)" glued to the next event
		if (pre && pre.index === 0 && raw.length > pre[0].length) parts.push(pre[0].trim(), raw.slice(pre[0].length).trim());
		else if (/^\((?:in|в) [^()]+\)\.?$/.test(raw.trim()) && parts.length) parts[parts.length - 1] += ' ' + raw.trim(); // "… a.m. (in X)."
		else parts.push(raw);
	}
	for (const raw of parts) {
		let s = raw.trim();
		if (!s) continue;
		if (/^\((?:This day )?due to kshaya\)\.?$/i.test(s)) { if (last()) last().name += ' ' + TEXT.kshayaNote; continue; }
		if (/^No fast\b/i.test(s) || /\bparan\b/i.test(s)) { special.push(s.replace(/\.$/, '')); continue; }
		const mahad = s.match(/^((?:Unmilani|Vyanjuli|Trisprisha|Paksha Varddhini|Jaya|Vijaya|Jayanti|Papanashini) Mahadvadashi)\.?$/);
		if (mahad) { day.ekadashi = { name: mahad[1] }; continue; }
		if (EKADASHI_NAME.test(s) && !/\b(appearance|disappearance|festival)\b/i.test(s)) { day.ekadashi = { name: s.replace(/\.$/, '') }; continue; }
		// 28 July 2026 correction: the Vishnu-shrinkhala Ekadashi is not "Fast for Vamanadev appearance"
		const vam = s.match(/^Fast for Vamanadev appearance\s*(\([^)]*\))?\.?$/i);
		if (vam) { day.events.push({ name: `Fast${vam[1] ? ' ' + vam[1] : ''}.` }); continue; }
		if (/^Fast\b(?! until)/i.test(s)) { day.events.push({ name: s }); continue; }
		if (/^(Fast until|Total fast|Full fast|Complete fast|\(optional fast\))/i.test(s) && last() && !/^Fast \(/.test(last().name)) {
			last().name = last().name.replace(/\.?$/, '. ') + s; continue;
		}
		const ev = byKey.get(eventKey(applyAliases(s)));
		const name = ev && !ev.template ? ev.en : s;
		const link = ev?.links?.[0]?.href ?? links.find((l) => l.text && s.includes(l.text.replace(/\.$/, '')))?.href;
		day.events.push({ name, ...(link ? { link } : {}) });
	}
	// a Vishnu-shrinkhala line: "Vishnu-shrinkhala-yoga." then "Fast (in X)." → "Fast (in X). Vishnu-shrinkhala-yoga." (as on the page)
	const y = day.events.findIndex((e) => /^Vishnu-shrinkhala-yoga\.?$/.test(e.name));
	if (y >= 0 && day.events[y + 1] && /^Fast\b/.test(day.events[y + 1].name)) {
		const [yoga] = day.events.splice(y, 1); day.events[y].name = day.events[y].name.replace(/\.?$/, '. ') + yoga.name.replace(/\.?$/, '.');
	}
	if (special.length) day.special = { name: special.join('. ') };
	for (const e of day.events) for (const [img, text] of Object.entries(IMAGES)) if (e.name.includes(text)) { e.img = img; day.img = img; }
	return day;
}

// hand-added catalogue events, on their computed Nabadwip dates
const manual = EVENTS.filter((e) => e.manual);
let written = 0;
for (const city of cities) {
	const file = path.join(SRC, `${city.slug}_${GAURABDA}.json`);
	if (!fs.existsSync(file)) continue;
	const src = JSON.parse(fs.readFileSync(file, 'utf8'));
	const dates = Object.keys(src).sort();
	const out = {};
	for (const d of dates) {
		const day = buildDay(src[d]);
		if (day.ekadashi || day.special || day.events.length) out[d] = day;
	}
	if (manual.length) {
		for (const f of computeFestivals(dates[0], dates.at(-1)).filter((f) => manual.some((m) => m.id === f.id))) {
			const ev = manual.find((m) => m.id === f.id);
			out[f.date] ??= { 'lunar-day': `${ev.masa} ${ev.paksha} ${ev.tithi}`, events: [] };
			if (!out[f.date].events.some((e) => e.name === f.en)) out[f.date].events.push({ name: f.en, ...(f.links ? { link: f.links[0].href } : {}) });
		}
	}
	const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
	fs.writeFileSync(path.join(OUT, `location-${city.city_id}.js`), 'export default ' + JSON.stringify(sorted));
	written++;
}
console.log(`Wrote ${written} client calendar files (Gaurabda ${GAURABDA}) to ${OUT}`);
