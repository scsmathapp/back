/**
 * Tithi test against assets/json/<city>_<gaurabda>.json only.
 *
 * A. Tithi title of each listed date vs the computed tithi at (a) the city's sunrise, (b) Nabadwip sunrise,
 *    (c) the rule the data follows: Ekadashi/Dvadashi labels from local sunrise, others from Nabadwip.
 * B. Parana windows "Paran between A and B":
 *      start = max(sunrise, end of Hari-vasara)   Hari-vasara = first ¼ of Dvadashi
 *      end   = min(end of Dvadashi, sunrise + ⅓ of daytime)
 *    Delayed starts and Dvadashi-limited ends encode tithi times, so they test the tithi engine.
 *
 * Sunrise: Surya Siddhanta everywhere (project decision). --sunrise=auto reproduces the published
 * calendar's mix (SS for Nabadwip/Navadvip, modern elsewhere) and --sunrise=modern is modern everywhere.
 *
 * Usage: node src/panjika/test/compareJson.js [--engines=ss,gupta,modern] [--bija-moon=deg] [--bija-apogee=deg]
 *        [--gupta-motion=instant|daily] [--sunrise=ss|auto|modern] [--city=slug] [--list]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as SS from '../astro/suryaSiddhanta.js';
import * as MOD from '../astro/modern.js';
import { tithiAt, tithiTransitions, setGuptaMotion } from '../tithi.js';
import { jdFromISO, tzOffsetMinutes, jdToDate } from '../time.js';
import { getLocation } from '../locations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../../assets/json');
const args = process.argv.slice(2);
const arg = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1];
const sunriseMode = arg('sunrise') || 'ss'; // project decision: SS sunrise everywhere ('auto' = SS Nabadwip + modern elsewhere, for comparison)
const onlyCity = arg('city');
const LIST = args.includes('--list');
const ENGINES = (arg('engines') || 'ss,gupta,modern').split(',');
const B = SS.MADAN_GUPTA_BIJA; // default: fitted to the printed Madan Gupta 1433 tables
SS.setBija({ moon: +(arg('bija-moon') ?? B.moon), moonApogee: +(arg('bija-apogee') ?? B.moonApogee), sun: +(arg('bija-sun') ?? B.sun) });
if (arg('gupta-motion')) setGuptaMotion(arg('gupta-motion'));

const NAMES = ['pratipad', 'dvitiya', 'tritiya', 'chaturthi', 'panchami', 'shashthi', 'saptami', 'ashtami',
	'navami', 'dashami', 'ekadashi', 'dvadashi', 'trayodashi', 'chaturdashi'];
function parseTitle(t) {
	const s = t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace('tririya', 'tritiya');
	if (s === 'purnima') return 14;
	if (s === 'amavasya') return 29;
	const [paksha, name] = s.split(/\s+/);
	const i = NAMES.indexOf(name);
	if (i < 0) return null;
	return paksha === 'gaura' ? i : i + 15;
}

const NAB = getLocation('nabadwip');
const nabCache = new Map();
function nabTithi(iso, e) {
	const k = iso + e;
	if (!nabCache.has(k)) nabCache.set(k, tithiAt(SS.sunrise(jdFromISO(iso), NAB.lat, NAB.lon).jdUT, e));
	return nabCache.get(k);
}
const sunEngine = (city) => sunriseMode === 'ss' || (sunriseMode === 'auto' && /^nab|^nav/.test(city)) ? SS : MOD;
const localMin = (jd, tz, jd0) => (jd - jd0) * 1440 + tzOffsetMinutes(tz, jdToDate(jd));
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

const mk = () => ({ local: [0, 0], nab: [0, 0], rule: [0, 0], fast: [0, 0], other: [0, 0] });
const A = Object.fromEntries(ENGINES.map((e) => [e, mk()]));
const add = (a, ok) => { a[0] += ok; a[1]++; };
const B = Object.fromEntries(ENGINES.map((e) => [e, { start: [], end: [], frac: [] }]));
const listRows = [];

for (const file of fs.readdirSync(DIR).sort()) {
	const fm = file.match(/^(.+)_(\d{3})\.json$/);
	if (!fm || (onlyCity && fm[1] !== onlyCity)) continue;
	const city = fm[1];
	let loc; try { loc = getLocation(city); } catch { continue; }
	const E = sunEngine(city);
	const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
	for (const [iso, day] of Object.entries(data)) {
		const jd0 = jdFromISO(iso);
		const sr = E.sunrise(jd0, loc.lat, loc.lon);
		if (!sr) continue;
		const S = sr.jdUT;

		// ---- A: tithi title
		const want = parseTitle(day['en-tithi-title'] || '');
		if (want !== null) {
			const fastDay = want % 15 === 10 || want % 15 === 11; // Ekadashi/Dvadashi labels may follow fasting rules
			for (const e of ENGINES) {
				const local = tithiAt(S, e), nab = nabTithi(iso, e);
				add(A[e].local, local === want);
				add(A[e].nab, nab === want);
				const ok = (fastDay ? local : nab) === want;
				add(A[e].rule, ok);
				add(fastDay ? A[e].fast : A[e].other, ok);
			}
		}

		// ---- B: parana window
		const p = (day['en-line'] || '').match(/Paran[^()]*?between (\d\d?):(\d\d) and (\d\d?):(\d\d)/);
		if (!p) continue;
		const ss = E.sunset(jd0, loc.lat, loc.lon);
		if (!ss) continue;
		const pubStart = +p[1] * 60 + +p[2], pubEnd = +p[3] * 60 + +p[4];
		const Sm = localMin(S, loc.tz, jd0);
		const thirdEnd = localMin(S + (ss.jdUT - S) / 3, loc.tz, jd0);
		const row = { city, iso, pub: `${p[1]}:${p[2]}–${p[3]}:${p[4]}`, sunrise: hm(Sm) };
		for (const e of ENGINES) {
			const tr = tithiTransitions(S - 2, S + 2, e);
			const k = tr.findIndex((x, j) => x.tithi % 15 === 11 && j > 0 && x.endJD > S - 1);
			if (k < 0) continue;
			const ds = tr[k - 1].endJD, de = tr[k].endJD;
			let predStart = Sm, predEnd = thirdEnd, deM = Infinity;
			if (de > S) { // Dvadashi still running at sunrise
				deM = localMin(de, loc.tz, jd0);
				predStart = Math.max(Sm, localMin(ds + (de - ds) / 4, loc.tz, jd0));
				predEnd = Math.min(deM, thirdEnd);
			}
			if (pubStart > Sm + 2) {
				B[e].start.push(predStart - pubStart); // delayed start → Hari-vasara test
				const dsM = localMin(ds, loc.tz, jd0);
				B[e].frac.push((pubStart - dsM) / ((de - ds) * 1440)); // fraction of Dvadashi elapsed at published start
			}
			if (deM < thirdEnd || pubEnd < thirdEnd - 2) B[e].end.push(predEnd - pubEnd); // Dvadashi-limited end
			row[e] = `${hm(predStart)}–${hm(predEnd)}`;
		}
		if (LIST) listRows.push(row);
	}
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '–') + '%';
const stats = (d) => {
	if (!d.length) return 'n=0';
	const s = [...d].sort((x, y) => x - y), q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1);
	const w = (m) => pct(s.filter((x) => x >= -0.5 - m && x <= m + 0.5).length, s.length);
	return `n=${s.length}  median ${q(0.5)}  5% ${q(0.05)}  95% ${q(0.95)}  |Δ|≤2 ${w(2)}  ≤10 ${w(10)}`;
};

console.log(`Engines: ${ENGINES.join(', ')}   bija: ${JSON.stringify(SS.bija)}   gupta motion: ${arg('gupta-motion') || 'instant'}`);
console.log(`Sunrise: ${sunriseMode === 'auto' ? 'SS for Nabadwip/Navadvip, modern elsewhere' : sunriseMode}\n`);
console.log('A. Published tithi title vs computed tithi');
console.log('           local sunrise   Nabadwip sunrise   rule*   (rule: Ekadashi/Dvadashi labels | other labels)');
for (const e of ENGINES) { const a = A[e]; console.log(`  ${e.padEnd(7)}  ${pct(...a.local).padStart(8)}       ${pct(...a.nab).padStart(8)}        ${pct(...a.rule).padStart(7)}   (${pct(...a.fast)} | ${pct(...a.other)})`); }
console.log('  * rule = Ekadashi/Dvadashi labels from local sunrise, all other labels from Nabadwip sunrise');
console.log('\nB1. Delayed parana start (computed − published, min) — end of Hari-vasara');
for (const e of ENGINES) console.log(`  ${e.padEnd(7)} ${stats(B[e].start)}`);
console.log('\nB1b. Fraction of Dvadashi elapsed at published delayed start (rows within 0.15–0.35; ideal 0.250)');
for (const e of ENGINES) {
	const c = B[e].frac.filter((x) => x > 0.15 && x < 0.35).sort((a, b) => a - b);
	const q = (p) => c[Math.floor(p * c.length)]?.toFixed(3);
	console.log(`  ${e.padEnd(7)} n=${c.length} of ${B[e].frac.length}  median ${q(0.5)}  25% ${q(0.25)}  75% ${q(0.75)}`);
}
console.log('\nB2. Parana end limited by Dvadashi (computed − published, min)');
for (const e of ENGINES) console.log(`  ${e.padEnd(7)} ${stats(B[e].end)}`);
if (LIST) for (const r of listRows) console.log(`${r.city} ${r.iso}  sunrise ${r.sunrise}  pub ${r.pub}  ss ${r.ss ?? '-'}  modern ${r.modern ?? '-'}`);
