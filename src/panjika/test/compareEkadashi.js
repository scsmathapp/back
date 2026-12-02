/**
 * Compare the Ekadashi module with the published calendars in assets/json.
 *
 *   fast dates    computed fast days vs days marked "<name> Ekadashi. Fast", "<x> Mahadvadashi. Fast",
 *                 "Fast today … ekadashi was short (kshaya)", "Fast for Vamanadev/Vishnu…"
 *   types         Mahadvadashi / viddha labels
 *   parana        start and end of "Paran between A and B" on the computed parana day
 *
 * Usage: node src/panjika/test/compareEkadashi.js [--city=slug] [--sunrise=ss|modern] [--tz=official|published] [--list]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { computeEkadashis } from '../ekadashi.js';
import { setTimeZoneMode } from '../locations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../../assets/json');
const args = process.argv.slice(2);
const arg = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1];
const onlyCity = arg('city');
const sunriseMode = arg('sunrise') || 'ss';
const LIST = args.includes('--list');
if (arg('tz')) setTimeZoneMode(arg('tz')); // 'published' = clocks of the published calendars (locations.js PUBLISHED_TZ)

const clean = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const FAST = /(?:Ekadashi|Mahadvadashi)\.\s*Fast\b(?! until)|Fast today[^.]*because ekadashi was short|Fast for (?:Vishnu|Vamanadev)/;
const PARANA = /(?:^|\.\s*)Paran(?: after worshipping Lord \w+ and)? between (\d\d?):(\d\d) and (\d\d?):(\d\d)/;
const LABEL = /(Unmilani|Vyanjuli|Trisprisha|Paksha Varddhini|Jaya|Vijaya|Jayanti|Papanashini) Mahadvadashi|dashami viddha|ekadashi was short/;
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

const tot = { pub: 0, calc: 0, matched: 0, labelOk: 0, labelN: 0 };
const paranaStart = [], paranaEnd = [];
const misses = [];
const perCity = new Map();

for (const file of fs.readdirSync(DIR).sort()) {
	const m = file.match(/^(.+)_(\d{3})\.json$/);
	if (!m || (onlyCity && m[1] !== onlyCity)) continue;
	const city = m[1];
	const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
	const dates = Object.keys(data).sort();
	const lo = addDays(dates[0], 3), hi = addDays(dates[dates.length - 1], -3);

	const pubFast = new Map(), pubParana = new Map();
	for (const [iso, d] of Object.entries(data)) {
		const line = clean(d['en-line']);
		if (iso >= lo && iso <= hi && FAST.test(line)) pubFast.set(iso, line.match(LABEL)?.[0] ?? null);
		const p = line.match(PARANA);
		if (p) pubParana.set(iso, { start: +p[1] * 60 + +p[2], end: +p[3] * 60 + +p[4] });
		const nf = line.match(/No fast today \(because (of dashami viddha at dawn|next day is mahadvadashi)\)/);
		if (nf && iso >= lo && iso <= hi) pubFast.set('nofast:' + iso, nf[1]);
	}

	let calc;
	try { calc = computeEkadashis(city, addDays(lo, -3), hi, { sunrise: sunriseMode }); } catch (e) { console.error(city, e.message); continue; }
	calc = calc.filter((c) => c.fastDate >= lo && c.fastDate <= hi);
	const c0 = perCity.get(city) || { pub: 0, ok: 0 };

	const pubDates = [...pubFast.keys()].filter((k) => !k.startsWith('nofast:'));
	tot.pub += pubDates.length; tot.calc += calc.length; c0.pub += pubDates.length;
	for (const c of calc) {
		const hit = pubFast.has(c.fastDate);
		if (hit) { tot.matched++; c0.ok++; }
		else misses.push(`${city} ${c.name}: computed ${c.fastDate} (${c.type})  published ${pubDates.filter((d) => Math.abs(Date.parse(d) - Date.parse(c.fastDate)) < 3 * 86400000).join(',') || '—'}`);
		// label agreement (Mahadvadashi / viddha / kshaya)
		const pubLabel = hit ? pubFast.get(c.fastDate) : null;
		const pubNo = c.noFast ? pubFast.get('nofast:' + c.noFast.date) : null;
		const calcLabel = c.mahadvadashi ?? (c.type === 'viddha' ? 'dashami viddha' : c.type === 'kshaya' ? 'ekadashi was short' : null);
		const pubAny = pubLabel ?? (pubNo === 'of dashami viddha at dawn' ? 'dashami viddha' : null);
		if (hit && (calcLabel || pubAny)) { tot.labelN++; if (calcLabel === pubAny || (c.type === 'viddha' && pubNo)) tot.labelOk++; }
		// parana
		const pp = pubParana.get(c.parana.date);
		if (hit && pp) { paranaStart.push(c.parana.startMin - pp.start); paranaEnd.push(c.parana.endMin - pp.end); }
		if (LIST) console.log(`${city} ${c.fastDate} ${c.name.padEnd(26)} ${c.type.padEnd(14)} parana ${c.parana.date} ${c.parana.start}–${c.parana.end}`
			+ `  | pub ${hit ? 'fast ✓' : 'fast ✗'} ${pp ? `${String(Math.floor(pp.start / 60)).padStart(2, '0')}:${String(pp.start % 60).padStart(2, '0')}–${String(Math.floor(pp.end / 60)).padStart(2, '0')}:${String(pp.end % 60).padStart(2, '0')}` : ''}`);
	}
	perCity.set(city, c0);
}

const stats = (d) => {
	if (!d.length) return 'n=0';
	const s = [...d].sort((a, b) => a - b), q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1);
	const w = (m) => (100 * s.filter((x) => x >= -m - 0.5 && x <= m + 0.5).length / s.length).toFixed(1) + '%';
	return `n=${s.length}  median ${q(0.5)}  5% ${q(0.05)}  95% ${q(0.95)}  |Δ|≤2 ${w(2)}  ≤5 ${w(5)}  ≤10 ${w(10)}`;
};
console.log(`Sunrise: ${sunriseMode}`);
console.log(`Fast dates: ${tot.matched} of ${tot.calc} computed match a published fast (${(100 * tot.matched / tot.calc).toFixed(2)}%); published fasts: ${tot.pub}`);
console.log(`Labels (Mahadvadashi / viddha / kshaya) agree: ${tot.labelOk} of ${tot.labelN}`);
console.log(`Parana start (computed − published, min): ${stats(paranaStart)}`);
console.log(`Parana end   (computed − published, min): ${stats(paranaEnd)}`);
if (onlyCity || args.includes("--all") || misses.length <= 40) { console.log('\nMismatched fast dates:'); misses.forEach((x) => console.log('  ' + x)); }
else {
	console.log(`\nMismatched fast dates: ${misses.length} (showing 40; use --city to see all for a city)`);
	misses.slice(0, 40).forEach((x) => console.log('  ' + x));
}
