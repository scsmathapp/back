/**
 * Compare Surya Siddhanta sunrise with the start of published parana windows
 * ("Paran between HH:MM and HH:MM") in assets/json/<city>_<gaurabda>.json.
 *
 * Parana normally opens at sunrise, so the start time is a sunrise sample; windows that
 * open later (Hari-vasara / Dvadashi rules) show up as large positive residuals and are
 * reported separately rather than counted as errors.
 *
 * Usage: node src/panjika/test/compareSunrise.js [--no-udayantara] [--exact-sine] [--city=slug]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSunrise } from '../sunrise.js';
import { setUseJyaTable } from '../astro/suryaSiddhanta.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../../assets/json');

const args = process.argv.slice(2);
const opts = { udayantara: !args.includes('--no-udayantara') };
if (args.includes('--modern')) opts.engine = 'modern';
const alt = args.find((a) => a.startsWith('--altitude='));
if (alt) opts.altitude = +alt.split('=')[1];
if (args.includes('--exact-sine')) setUseJyaTable(false);
const onlyCity = (args.find((a) => a.startsWith('--city=')) || '').split('=')[1];

const LATE = 15; // minutes; parana starting later than this after SS sunrise is treated as a rule-delayed window
const diffs = [], late = [], odd = [], perCity = new Map(), skipped = new Set();

for (const file of fs.readdirSync(DIR).sort()) {
	const m = file.match(/^(.+)_(\d{3})\.json$/);
	if (!m || (onlyCity && m[1] !== onlyCity)) continue;
	const city = m[1];
	const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
	for (const [iso, day] of Object.entries(data)) {
		const p = (day['en-line'] || '').match(/Paran[^()]*?between (\d\d?):(\d\d) and (\d\d?):(\d\d)/);
		if (!p) continue;
		let sr;
		try { sr = getSunrise(iso, city, opts); } catch (e) { skipped.add(city); continue; }
		if (!sr) continue;
		const pub = +p[1] + +p[2] / 60;
		const d = (sr.hours - pub) * 60; // SS − published, minutes
		const row = { city, iso, ss: sr.time, pub: `${p[1]}:${p[2]}`, d };
		if (d < -LATE) { late.push(row); continue; }
		if (d > 60) { odd.push(row); continue; } // window opens well before sunrise (e.g. just after midnight)
		diffs.push(row);
		if (!perCity.has(city)) perCity.set(city, []);
		perCity.get(city).push(d);
	}
}

const stats = (a) => {
	const s = [...a].sort((x, y) => x - y);
	const mean = s.reduce((t, x) => t + x, 0) / s.length;
	const q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
	return { n: s.length, mean, median: q(0.5), p05: q(0.05), p95: q(0.95), min: s[0], max: s[s.length - 1],
		within2: s.filter((x) => Math.abs(x) <= 2).length / s.length, within5: s.filter((x) => Math.abs(x) <= 5).length / s.length };
};
const f = (x) => x.toFixed(1).padStart(6);

console.log(opts.engine === 'modern'
	? `Engine: modern almanac (Meeus/NOAA), horizon altitude ${opts.altitude ?? -0.833}°`
	: `Engine: Surya Siddhanta, udayantara=${opts.udayantara}, sine=${args.includes('--exact-sine') ? 'exact' : 'SS jya table'}`);
if (skipped.size) console.log('Skipped (no coordinates):', [...skipped].join(', '));
const all = stats(diffs.map((r) => r.d));
console.log(`\nAll samples (SS sunrise − published parana start, minutes): n=${all.n}`);
console.log(`  mean ${f(all.mean)}  median ${f(all.median)}  5% ${f(all.p05)}  95% ${f(all.p95)}  min ${f(all.min)}  max ${f(all.max)}`);
console.log(`  |Δ| ≤ 2 min: ${(all.within2 * 100).toFixed(1)}%   |Δ| ≤ 5 min: ${(all.within5 * 100).toFixed(1)}%`);
console.log(`  Excluded as rule-delayed parana (published > ${LATE} min after SS sunrise): ${late.length}`);
console.log(`  Excluded as non-sunrise windows (published > 60 min before SS sunrise): ${odd.length}`);

console.log('\nPer city:   n    mean  median     5%    95%');
for (const [city, a] of [...perCity].sort()) {
	const s = stats(a);
	console.log(`${city.padEnd(26)}${String(s.n).padStart(4)} ${f(s.mean)} ${f(s.median)} ${f(s.p05)} ${f(s.p95)}`);
}

if (onlyCity) {
	console.log('\nSamples:');
	for (const r of diffs) console.log(`${r.iso}  SS ${r.ss}  pub ${r.pub}  Δ ${f(r.d)}`);
}
