/**
 * Compare tithi start/end instants with the printed Madan Gupta Full Panjika 1433 tables
 * (data/madanGupta1433.json: Ekadashi, Purnima, Amavasya).
 *
 * Usage: node src/panjika/test/compareMadanGupta.js [--engines=ss,gupta,modern] [--bija-moon=] [--bija-apogee=] [--bija-sun=] [--clock=kb,ku | --clock=0,0] [--list]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as SS from '../astro/suryaSiddhanta.js';
import { tithiTransitions, setPanjikaClock } from '../tithi.js';
import { jdFromISO } from '../time.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/madanGupta1433.json'), 'utf8'));
const args = process.argv.slice(2);
const arg = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const ENGINES = arg('engines', 'ss,modern').split(',');
const LIST = args.includes('--list');
if (arg('clock')) { const [kb, ku] = arg('clock').split(',').map(Number); setPanjikaClock({ bhujantara: kb, udayantara: ku }); }
SS.setBija({ ...SS.MADAN_GUPTA_BIJA,
	...(arg('bija-moon') != null ? { moon: +arg('bija-moon') } : {}),
	...(arg('bija-apogee') != null ? { moonApogee: +arg('bija-apogee') } : {}),
	...(arg('bija-sun') != null ? { sun: +arg('bija-sun') } : {}) });

// ---------------------------------------------------------------- Bengali dates → Gregorian
export const BENGALI_MONTHS = ['Baishakh', 'Jyaishtha', 'Asharh', 'Shravan', 'Bhadra', 'Ashvin', 'Kartik',
	'Agrahayan', 'Poush', 'Magh', 'Phalgun', 'Chaitra'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekday = (iso) => WEEKDAYS[new Date(iso + 'T00:00:00Z').getUTCDay()];

/** Month starts fixed by the printed weekdays (each month: the only start consistent with all of them). */
function monthStarts() {
	const cons = BENGALI_MONTHS.map(() => []);
	const add = (s) => { const m = s.match(/^(\d+) (\w+) (Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/); if (m) cons[BENGALI_MONTHS.indexOf(m[2])].push([+m[1], m[3]]); };
	for (const e of DATA.ekadashi) add(e.fast);
	for (const e of [...DATA.purnima, ...DATA.amavasya]) { add(e.start); add(e.end); }
	const starts = {};
	let approx = '2026-04-15'; // 1 Baishakh 1433 (2 Baishakh = 16 April, printed)
	BENGALI_MONTHS.forEach((m, i) => {
		const ok = [-2, -1, 0, 1, 2].map((d) => addDays(approx, d))
			.filter((s) => cons[i].every(([day, wd]) => weekday(addDays(s, day - 1)) === wd));
		if (ok.length !== 1) throw new Error(`${m}: ${ok.length} candidate starts ${ok}`);
		starts[m] = ok[0];
		approx = addDays(ok[0], i < 5 ? 31 : 30);
	});
	return starts;
}
const STARTS = monthStarts();

/** Printed "<day> <month> [weekday] <part> h:mm" → JD (UT). */
function parseTime(s) {
	const m = s.match(/^(\d+) (\w+)(?: \w{3})? (diba|apah|sandhya|ratri|shesharatri) (\d+):(\d+)$/);
	if (!m) throw new Error(`cannot parse ${s}`);
	let [, day, month, part, h, min] = m;
	h = +h; min = +min;
	let iso = addDays(STARTS[month], +day - 1);
	if (part === 'diba') { if (h < 7) h += 12; }
	else if (part === 'apah' || part === 'sandhya') { if (h < 12) h += 12; }
	else if (part === 'ratri') { if (h === 12) { h = 0; iso = addDays(iso, 1); } else if (h < 6) iso = addDays(iso, 1); else h += 12; }
	else if (part === 'shesharatri') iso = addDays(iso, 1);
	return { jd: jdFromISO(iso) + (h + min / 60 - 5.5) / 24, iso, hm: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

// ---------------------------------------------------------------- printed instants
export const items = []; // { label, tithiEnding, jd }
for (const e of DATA.ekadashi) {
	const s = parseTime(e.start), t = parseTime(e.end);
	items.push({ label: `Ekadashi ${e.fast} start`, ends: [9, 24], ...s }, { label: `Ekadashi ${e.fast} end`, ends: [10, 25], ...t });
}
for (const e of DATA.purnima) items.push({ label: `Purnima start`, ends: [13], ...parseTime(e.start) }, { label: `Purnima end`, ends: [14], ...parseTime(e.end) });
for (const e of DATA.amavasya) items.push({ label: `Amavasya start`, ends: [28], ...parseTime(e.start) }, { label: `Amavasya end`, ends: [29], ...parseTime(e.end) });
items.sort((a, b) => a.jd - b.jd);

console.log('Bengali month starts (from printed weekdays):', STARTS);
const from = items[0].jd - 3, to = items.at(-1).jd + 3;
const fmt = (x) => `${x >= 0 ? '+' : ''}${x.toFixed(0)}`;
for (const eng of ENGINES) {
	const tr = tithiTransitions(from, to, eng);
	const diffs = [];
	for (const it of items) {
		const c = tr.filter((x) => it.ends.includes(x.tithi)).reduce((a, b) => (Math.abs(b.endJD - it.jd) < Math.abs(a.endJD - it.jd) ? b : a));
		it[eng] = (c.endJD - it.jd) * 1440;
		diffs.push(it[eng]);
	}
	const sorted = [...diffs].sort((a, b) => a - b), n = diffs.length;
	const mean = diffs.reduce((a, b) => a + b, 0) / n;
	const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
	const within = (m) => diffs.filter((d) => Math.abs(d) <= m).length;
	console.log(`\n${eng}: computed − printed (min), n=${n}: mean ${mean.toFixed(1)}, sd ${sd.toFixed(1)}, median ${sorted[n >> 1].toFixed(1)}, ` +
		`min ${sorted[0].toFixed(0)}, max ${sorted[n - 1].toFixed(0)}; |d|≤2: ${within(2)}, ≤5: ${within(5)}, ≤15: ${within(15)}`);
}
if (LIST) {
	console.log('\nprinted (IST)            ' + ENGINES.map((e) => e.padStart(8)).join(''));
	for (const it of items) console.log(`${it.iso} ${it.hm}  ${it.label.padEnd(36)}${ENGINES.map((e) => fmt(it[e]).padStart(8)).join('')}`);
}
