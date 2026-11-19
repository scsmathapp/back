/**
 * Compare the festival module with the published calendars in assets/json.
 * Every published event sentence is matched to its catalogue event; its published date is compared with
 * the computed date (same event, nearest occurrence).
 *
 * Usage: node src/panjika/test/compareFestivals.js [--city=slug] [--list]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { computeFestivals, EVENTS } from '../festivals.js';
import { eventSentences, eventKey } from '../tools/eventText.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../../assets/json');
const args = process.argv.slice(2);
const onlyCity = (args.find((a) => a.startsWith('--city=')) || '').split('=')[1];
const LIST = args.includes('--list');
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

// catalogue key → event
const byKey = new Map();
for (const ev of EVENTS) {
	for (const t of [ev.en, ...(ev.otherWordings || [])]) byKey.set(eventKey(t), ev);
}

const computed = computeFestivals('2023-02-01', '2027-05-31');
const calcByEvent = new Map();
for (const c of computed) {
	if (c.day > 1) continue;
	if (!calcByEvent.has(c.id)) calcByEvent.set(c.id, []);
	calcByEvent.get(c.id).push(c.date);
}

const tot = { n: 0, ok: 0, unknown: 0 }, offs = new Map(), misses = new Map(), perCity = new Map();
for (const file of fs.readdirSync(DIR).sort()) {
	const m = file.match(/^(.+)_(\d{3})\.json$/);
	if (!m || (onlyCity && m[1] !== onlyCity)) continue;
	const city = m[1];
	const pc = perCity.get(city) || { n: 0, ok: 0 };
	const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
	const seen = new Set();
	for (const [iso, day] of Object.entries(data)) {
		for (const { key } of eventSentences(day['en-line'])) {
			const ev = byKey.get(key);
			if (!ev) { tot.unknown++; continue; }
			const dates = calcByEvent.get(ev.id) || [];
			if (!dates.length) continue;
			const near = dates.reduce((a, b) => (Math.abs(dayDiff(b, iso)) < Math.abs(dayDiff(a, iso)) ? b : a));
			const d = dayDiff(near, iso);
			if (Math.abs(d) > 20) continue; // occurrence outside the computed window
			const id = `${ev.id}|${near}`;
			if (seen.has(id)) continue; // multi-day events / duplicate mentions
			seen.add(id);
			tot.n++; pc.n++;
			offs.set(d, (offs.get(d) || 0) + 1);
			if (d === 0) { tot.ok++; pc.ok++; }
			else {
				const k = `${ev.id} ${ev.en.slice(0, 70)} | computed ${near} published ${iso}`;
				if (!misses.has(k)) misses.set(k, []);
				misses.get(k).push(city);
			}
		}
	}
	perCity.set(city, pc);
}

console.log(`Events matched to the catalogue: ${tot.n} (unrecognised sentences: ${tot.unknown})`);
console.log(`Same date: ${tot.ok} of ${tot.n} (${(100 * tot.ok / tot.n).toFixed(2)}%)`);
console.log('Computed − published (days):', Object.fromEntries([...offs].sort((a, b) => a[0] - b[0])));
const worst = [...perCity].map(([c, p]) => [c, 100 * p.ok / p.n]).sort((a, b) => a[1] - b[1]).slice(0, 6);
if (!onlyCity) console.log('Lowest cities:', worst.map(([c, p]) => `${c} ${p.toFixed(1)}%`).join(', '));
console.log('\nMismatches (event | dates | cities):');
for (const [k, cities] of [...misses].sort((a, b) => b[1].length - a[1].length).slice(0, LIST ? 1000 : 40)) {
	console.log(`  ${k} | ${cities.length} ${cities.length > 4 ? 'cities' : cities.join(',')}`);
}
