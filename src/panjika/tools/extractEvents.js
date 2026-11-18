/**
 * Build the lunar-date event catalogue from assets/json (all cities, all Gaurabdas).
 *
 * Outputs (src/panjika/data/):
 *   cities.json            every city in assets/json with coordinates, time zone and available Gaurabdas
 *   events.json            non-Ekadashi events → lunar date (masa, paksha, tithi), en + ru text, notes
 *   ekadashi.json          Ekadashi name for each (masa, paksha), incl. Purushottam month
 *   extraction-report.json what needs a human look: events whose lunar date varies between years
 *                          without an explanation, likely duplicate wordings, events seen only outside Nabadwip
 *
 * Nabadwip is the master: festival dates in every city follow the tithi at Nabadwip sunrise.
 * Nabadwip files: navadvip_538/539 and nabadwip_540/541 (same city, two spellings).
 * Ekadashi fasts, parana times and "Fast (in X)" notes are computed by the engine, so they are not stored
 * as events; only the Ekadashi names are kept.
 *
 * Usage: node src/panjika/tools/extractEvents.js
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getLocation } from '../locations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(__dirname, '../../assets/json');
const OUT = path.resolve(__dirname, '../data');
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- lunar date parsing

/** Gaudiya months in Gaurabda order (Purushottam is inserted as the adhika month when it occurs). */
export const MASAS = ['Vishnu', 'Madhusudan', 'Trivikram', 'Vaman', 'Sridhar', 'Hrishikesh',
	'Padmanabha', 'Damodar', 'Keshava', 'Narayana', 'Madhava', 'Govinda'];
const TITHIS = ['Pratipad', 'Dvitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami',
	'Ashtami', 'Navami', 'Dashami', 'Ekadashi', 'Dvadashi', 'Trayodashi', 'Chaturdashi'];

function parseMasa(t) {
	const m = (t || '').match(/^(\w+)(?:\s*\((1st|2nd) half\))?$/);
	if (!m) return null;
	if (m[1] === 'Purushottam') return { masa: 'Purushottam', adhika: true };
	if (!MASAS.includes(m[1])) return null;
	return m[2] ? { masa: m[1], half: m[2] === '1st' ? 1 : 2 } : { masa: m[1] };
}

function parseTithi(t) {
	const s = (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace('Tririya', 'Tritiya');
	if (s === 'Purnima') return { paksha: 'Gaura', tithi: 'Purnima', n: 15 };
	if (s === 'Amavasya') return { paksha: 'Krishna', tithi: 'Amavasya', n: 15 };
	const [p, name] = s.split(/\s+/);
	const i = TITHIS.indexOf(name);
	if (i < 0 || !['Gaura', 'Krishna'].includes(p)) return null;
	return { paksha: p, tithi: name, n: i + 1 };
}

const lunarKey = (l) => `${l.masa}|${l.paksha}|${l.n}`;
const lunarStr = (l) => `${l.masa} ${l.paksha} ${l.tithi}`;

// ---------------------------------------------------------------- text handling

const clean = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
	.replace(/([a-z])\.?kshaya\)\)\.?/g, '$1 (because tithi is short (kshaya)).') // mangled "…Acharyakshaya))" in some source lines
	.replace(/\s+/g, ' ').trim();
const splitSentences = (s) => clean(s).split(/(?<=[.!])\s+(?=[A-ZА-ЯЁ(«"])/).filter(Boolean);

const SHIFT_NOTE = /\s*\((?:because|due to) [^()]*(?:\([^()]*\))?[^()]*\)/i; // "(because dvitiya tithi is short (kshaya))"
const IN_CITY = /\s*\((?:in|в) [^()]+\)/gi;
const PARENS = /\s*\([^()]*(?:\([^()]*\))?[^()]*\)/g;

/** Key used to recognise the same event across years, cities and small wording changes. */
const eventKey = (s) => s.replace(PARENS, '').replace(/\d+(?:st|nd|rd|th)?/g, '#')
	.toLowerCase().replace(/[^a-z#]+/g, ' ').trim();

/** Sentences computed by the engine, not stored. */
const COMPUTED = [
	/^paran\b/i, /\bparan between\b/i, /^fast\.?$/i, /^fast \((in|в) /i, /^no fast today/i,
	/mahadvadashi\.?$/i, /^fast for (vishnu|vamanadev)/i, /^\(due to kshaya\)\.?$/i
];
/** Computed phrase that can prefix a real event in the same sentence. */
const COMPUTED_PREFIX = /^fast today(?: \((?:in|в) [^()]+\))?,? because ekadashi was short \(kshaya\)\.?\s*/i;
/** Sentences that annotate the previous event on the same day. */
const ANNOTATION = [/^fast until/i, /^total fast/i, /^\(optional fast\)/i, /^fasting /i];
/** Wording fixes applied before keying: typos and renamed wordings in the source. */
const ALIASES = [
	[/Gabh Goswamiastinemi/g, 'Gabhastinemi'],
	[/Srila Gadadhar Pandit Goswami\b/g, 'Srila Gadadhar Pandit'],
	[/\bTridnadi\b/g, 'Tridandi']
];
const applyAliases = (s) => ALIASES.reduce((t, [p, r]) => t.replace(p, r), s);
const EKADASHI_NAME = /^(?:Sri\s+)?([\w\s-]+?)\s+Ekadashi\.?$/i;

// ---------------------------------------------------------------- read all files

const files = fs.readdirSync(SRC).filter((f) => /_\d{3}\.json$/.test(f)).sort();
const cities = new Map();
const isNabadwip = (c) => c === 'nabadwip' || c === 'navadvip';
const events = new Map();
const ekadashi = new Map();
const unparsed = [];
const bump = (m, k, v = 1) => m.set(k, (m.get(k) || 0) + v);

for (const file of files) {
	const [, city, g] = file.match(/^(.+)_(\d{3})\.json$/);
	const gaurabda = +g;
	if (!cities.has(city)) cities.set(city, new Set());
	cities.get(city).add(gaurabda);
	const master = isNabadwip(city);
	const data = JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8'));

	for (const [iso, day] of Object.entries(data)) {
		const masa = parseMasa(day['en-masa-title']);
		const tithi = parseTithi(day['en-tithi-title']);
		if (!masa || !tithi) { unparsed.push({ file, iso, masa: day['en-masa-title'], tithi: day['en-tithi-title'] }); continue; }
		const lunar = { ...masa, ...tithi };
		const en = splitSentences(day['en-line']);
		const ru = splitSentences(day['ru-line']);
		const aligned = en.length === ru.length;
		let last = null;

		en.forEach((raw, i) => {
			const sentence = applyAliases(raw.replace(COMPUTED_PREFIX, '').trim());
			const ruText = aligned ? ru[i]?.replace(IN_CITY, '').trim() : null;
			if (!sentence || COMPUTED.some((r) => r.test(sentence))) return;

			if (EKADASHI_NAME.test(sentence) && !/\b(appearance|disappearance|festival)\b/i.test(sentence)) {
				const k = `${lunar.masa}|${lunar.paksha}`;
				if (!ekadashi.has(k)) ekadashi.set(k, { masa: lunar.masa, paksha: lunar.paksha, names: new Map(), ru: new Map() });
				bump(ekadashi.get(k).names, sentence.replace(/\.$/, ''));
				if (ruText) bump(ekadashi.get(k).ru, ruText.replace(/\.$/, ''));
				return;
			}
			if (ANNOTATION.some((r) => r.test(sentence)) && last) { last.annotations.add(sentence.replace(/\.$/, '')); return; }

			const key = eventKey(sentence);
			if (!key) return;
			if (!events.has(key)) events.set(key, { key, texts: new Map(), ru: new Map(), annotations: new Set(), occurrences: [] });
			const ev = events.get(key);
			const shift = sentence.match(SHIFT_NOTE)?.[0]?.trim() || null;
			ev.occurrences.push({ city, gaurabda, iso, lunar, master, shift });
			if (master) {
				const t = sentence.replace(SHIFT_NOTE, '').replace(IN_CITY, '').trim();
				ev.texts.set(t, Math.max(ev.texts.get(t) || 0, gaurabda)); // latest Gaurabda each wording was used
				(ev.textDates ||= new Map()).set(iso, t);
				if (ruText) ev.ru.set(ruText.replace(SHIFT_NOTE, ''), Math.max(ev.ru.get(ruText) || 0, gaurabda));
			}
			last = ev;
		});
	}
}

// ---------------------------------------------------------------- aggregate

const mode = (arr) => { const c = new Map(); arr.forEach((x) => bump(c, x)); return [...c].sort((a, b) => b[1] - a[1]); };
const latest = (m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
const masaOrder = (m) => (m === 'Purushottam' ? 4.5 : MASAS.indexOf(m));
const dayNum = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000;
const dayOfYear = (iso) => dayNum(iso) - Date.UTC(+iso.slice(0, 4), 0, 0) / 86400000;

const eventList = [];
const report = { unexplainedLunarShift: [], solarOrGregorian: [], onlyOutsideNabadwip: [], likelyDuplicates: [], unparsedDays: unparsed };

for (const ev of events.values()) {
	const nab = ev.occurrences.filter((o) => o.master);
	if (!nab.length) {
		report.onlyOutsideNabadwip.push({ text: [...new Set(ev.occurrences.map((o) => o.city))].length + ' cities: ' + ev.key,
			examples: ev.occurrences.slice(0, 3).map((o) => `${o.city} ${o.iso} ${lunarStr(o.lunar)}`) });
		continue;
	}
	// Unique dates (files overlap), then collapse consecutive-day runs into one occurrence with a length.
	const byDate = new Map(nab.map((o) => [o.iso, o]));
	const occ = [];
	for (const o of [...byDate.values()].sort((a, b) => a.iso.localeCompare(b.iso))) {
		const prev = occ[occ.length - 1];
		if (prev && dayNum(o.iso) - dayNum(prev.lastIso) === 1) { prev.days++; prev.lastIso = o.iso; continue; }
		occ.push({ ...o, days: 1, lastIso: o.iso });
	}
	const days = mode(occ.map((o) => o.days))[0][0];
	const [mk] = (mode(occ.filter((o) => !o.shift).map((o) => lunarKey(o.lunar)))[0] || mode(occ.map((o) => lunarKey(o.lunar)))[0]);
	const canonical = occ.find((o) => lunarKey(o.lunar) === mk).lunar;
	const deviations = occ.filter((o) => lunarKey(o.lunar) !== mk);

	// Gregorian: same month-day every year. Solar: within ±1 day every year (e.g. Makar Sankranti).
	const mmdd = mode(occ.map((o) => o.iso.slice(5)));
	const drifts = deviations.length > 0 && occ.length > 1;
	const gregorian = drifts && mmdd[0][1] === occ.length;
	const doys = occ.map((o) => dayOfYear(o.iso));
	const solar = drifts && !gregorian && Math.max(...doys) - Math.min(...doys) <= 1;

	const en = latest(ev.texts);
	const entry = { id: '', en, ru: latest(ev.ru) };
	if (gregorian || solar) {
		Object.assign(entry, { basis: gregorian ? 'gregorian' : 'solar', ...(gregorian ? { gregorian: mmdd[0][0] } : {}),
			observedDates: occ.map((o) => o.iso) });
		report.solarOrGregorian.push({ en, basis: entry.basis, occurrences: occ.map((o) => `${o.iso} (${lunarStr(o.lunar)})`) });
	} else {
		Object.assign(entry, { basis: 'lunar', masa: canonical.masa, paksha: canonical.paksha, tithi: canonical.tithi, tithiNumber: canonical.n,
			...(canonical.half ? { half: canonical.half } : {}) });
		const unexplained = deviations.filter((o) => !o.shift);
		if (unexplained.length) {
			report.unexplainedLunarShift.push({ en, canonical: lunarStr(canonical),
				occurrences: occ.map((o) => `${o.iso} ${lunarStr(o.lunar)}${o.days > 1 ? ` (+${o.days - 1} days)` : ''}${o.shift ? ' ' + o.shift : ''}`) });
		}
		const shifts = deviations.filter((o) => o.shift).map((o) => `${o.iso} → ${lunarStr(o.lunar)} ${o.shift}`);
		if (shifts.length) entry.shiftedWhen = shifts;
	}
	if (days > 1) entry.days = days;
	// Year counts ("153rd appearance", "year 541 Gaurabda"): the number rises by one per calendar year.
	// template uses {ordinal} / {n}; count for an occurrence in Gregorian year Y = countBase.n + (Y − countBase.year).
	// Numbers that do not rise steadily (e.g. a computed time "before 12:37") are not templated.
	const numberIn = (t) => +(t.match(/(\d+)(?:st|nd|rd|th)?/)?.[1] ?? NaN);
	const dated = [...(ev.textDates || [])].map(([iso, t]) => ({ year: +iso.slice(0, 4), n: numberIn(t), t }))
		.filter((x) => Number.isFinite(x.n)).sort((a, b) => a.year - b.year);
	const offsets = mode(dated.map((x) => x.n - x.year));
	if (new Set(dated.map((x) => x.n)).size > 1 && offsets[0][1] >= 0.75 * dated.length) {
		const base = dated.filter((x) => x.n - x.year === offsets[0][0]).pop();
		entry.template = base.t.replace(/\d+(?:st|nd|rd|th)\b/, '{ordinal}').replace(/\b\d+\b/, '{n}');
		entry.countBase = { year: base.year, n: base.n };
		entry.en = base.t;
	}
	if (ev.annotations.size) entry.notes = [...ev.annotations];
	entry.years = [...new Set(occ.map((o) => o.gaurabda))].sort();
	const others = [...ev.texts.keys()].filter((t) => t !== entry.en && t.replace(/\.$/, '') !== entry.en.replace(/\.$/, ''));
	if (others.length && !entry.template) entry.otherWordings = others;
	eventList.push(entry);
}

const ord = (e) => (e.masa ? masaOrder(e.masa) : 99);
eventList.sort((a, b) => ord(a) - ord(b) || (a.paksha === b.paksha ? 0 : a.paksha === 'Krishna' ? -1 : 1)
	|| (a.tithiNumber ?? 0) - (b.tithiNumber ?? 0) || a.en.localeCompare(b.en));
eventList.forEach((e, i) => { e.id = `E${String(i + 1).padStart(3, '0')}`; });

// Likely duplicates: same month and paksha, at most one tithi apart, near-identical wording.
function similarity(a, b) { // normalised Levenshtein
	const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
	for (let j = 1; j <= n; j++) d[0][j] = j;
	for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
		d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
	return 1 - d[m][n] / Math.max(m, n);
}
const lunarEvents = eventList.filter((e) => e.masa).map((e) => ({ e, k: eventKey(e.en) }));
for (let i = 0; i < lunarEvents.length; i++) {
	for (let j = i + 1; j < lunarEvents.length; j++) {
		const A = lunarEvents[i], B = lunarEvents[j];
		if (A.e.masa !== B.e.masa || A.e.paksha !== B.e.paksha || Math.abs(A.e.tithiNumber - B.e.tithiNumber) > 1) continue;
		const contained = (A.k.includes(B.k) || B.k.includes(A.k)) && Math.min(A.k.length, B.k.length) > 20;
		if (contained || similarity(A.k, B.k) >= 0.85) {
			report.likelyDuplicates.push([A, B].map(({ e }) => `${e.id} (${e.masa} ${e.paksha} ${e.tithi}, years ${e.years.join('/')}): ${e.en}`));
		}
	}
}

// Ekadashi list in calendar order.
const ekList = [...ekadashi.values()].map((e) => {
	const names = [...e.names].sort((a, b) => b[1] - a[1]);
	return { masa: e.masa, paksha: e.paksha, en: names[0][0], ru: [...e.ru].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
		...(names.length > 1 ? { otherWordings: names.slice(1).map((x) => x[0]) } : {}) };
}).sort((a, b) => masaOrder(a.masa) - masaOrder(b.masa) || (a.paksha === 'Krishna' ? -1 : 1));

// Cities.
const cityList = [...cities].map(([slug, years]) => {
	let loc = null; try { loc = getLocation(slug); } catch { /* no coordinates */ }
	return { slug, name: loc?.name ?? slug, lat: loc ? +loc.lat.toFixed(4) : null, lon: loc ? +loc.lon.toFixed(4) : null,
		tz: loc?.tz ?? null, gaurabdas: [...years].sort(), ...(isNabadwip(slug) ? { master: true } : {}) };
}).sort((a, b) => a.slug.localeCompare(b.slug));

const write = (f, d) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(d, null, '\t') + '\n');
write('cities.json', cityList);
write('events.json', eventList);
write('ekadashi.json', ekList);
write('extraction-report.json', report);

const count = (b) => eventList.filter((e) => e.basis === b).length;
console.log(`cities: ${cityList.length}   events: ${eventList.length} (lunar ${count('lunar')}, solar ${count('solar')}, gregorian ${count('gregorian')})   ekadashi: ${ekList.length}`);
console.log(`report: ${report.unexplainedLunarShift.length} unexplained lunar shifts, ${report.likelyDuplicates.length} likely duplicates, `
	+ `${report.onlyOutsideNabadwip.length} only outside Nabadwip, ${unparsed.length} unparsed days`);
