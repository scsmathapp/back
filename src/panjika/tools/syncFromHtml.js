/**
 * Bring data/events.json up to date with a published scsmath.com calendar page (HTML), e.g. the
 * Gaurabda 541 "Gaudiya Festival Dates" page: current wording of each event and its links.
 *
 * For every dated entry of the page: the lunar date comes from the month heading (<h3>) and the tithi
 * title; each sentence is matched to a catalogue event of that lunar date (same key, or similar wording),
 * also one tithi either side (kshaya shifts). Then, with --apply:
 *   - en          set to the page wording (the previous wording is kept in otherWordings)
 *   - links       [{ text, href }]: the linked part of the sentence and its absolute URL
 *   - years       the page's Gaurabda added
 * Sentences with no catalogue event are reported (and added with --apply --add); catalogue events of the
 * page's period that the page does not mention are reported.
 *
 * Usage: node src/panjika/tools/syncFromHtml.js <page.html> [--base=http://scsmath.com/events/x/] [--apply] [--add]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { eventKey, applyAliases, COMPUTED, COMPUTED_PREFIX, ANNOTATION, EKADASHI_NAME } from './eventText.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EVENTS_FILE = path.resolve(__dirname, '../data/events.json');
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const BASE = (args.find((a) => a.startsWith('--base=')) || '--base=http://scsmath.com/events/calendar/').slice(7);
const APPLY = args.includes('--apply'), ADD = args.includes('--add');
if (!file) { console.error('usage: syncFromHtml.js <page.html> [--apply] [--add]'); process.exit(1); }

const TITHIS = ['Pratipad', 'Dvitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami',
	'Ashtami', 'Navami', 'Dashami', 'Ekadashi', 'Dvadashi', 'Trayodashi', 'Chaturdashi'];
const TITHI_ALIASES = { Tririya: 'Tritiya' }; // typo in the page
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"');

// ---------------------------------------------------------------- page → entries with link ranges
const html = fs.readFileSync(file, 'utf8');
const gaurabda = +(html.match(/\((\d{3}) year of Gaurabda era\)/) || [])[1];
const entries = [];
let masa = null, half = null;
const blocks = /<h3[^>]*>([\s\S]*?)<\/h3>|<p[^>]*>([\s\S]*?)<\/p>/gi;
for (let m; (m = blocks.exec(html));) {
	if (m[1] != null) {
		const t = decode(m[1].replace(/<[^>]+>/g, '')).trim();
		const h = t.match(/^(\w+)(?:\s*\((1st|2nd) half\))?/);
		masa = h[1]; half = h[2] ? (h[2] === '1st' ? 1 : 2) : null;
		continue;
	}
	// text with link ranges
	let text = '';
	const links = [];
	const parts = m[2].split(/(<a\s[^>]*>|<\/a>|<[^>]+>)/i);
	let open = null;
	for (const p of parts) {
		const a = p.match(/^<a\s[^>]*href="([^"]+)"/i);
		if (a) { open = { href: new URL(a[1], BASE).href, start: text.length }; continue; }
		if (/^<\/a>/i.test(p)) { if (open) links.push({ ...open, end: text.length }); open = null; continue; }
		if (p.startsWith('<')) continue;
		text += decode(p).replace(/\s+/g, ' ');
	}
	const head = text.match(/^\s*(\d+)\.\s*(?:\w+ \d{4} )?\((\w{3})\)\s+(?:(Krishna|Gaura) (\w+)|(Purnima|Amavasya))(?: \(in \w+\))?\.\s*/);
	if (!head || !masa) continue;
	const tname = head[5] ?? (TITHI_ALIASES[head[4]] || head[4]);
	const paksha = head[3] ?? (head[5] === 'Purnima' ? 'Gaura' : 'Krishna');
	const tithiNumber = head[5] ? 15 : TITHIS.indexOf(tname) + 1;
	entries.push({ day: head[1], masa, half, paksha, tithiNumber, text, offset: head[0].length, links });
}

// ---------------------------------------------------------------- sentences with their links
function sentences(e) {
	const out = [];
	const body = e.text;
	const re = /(?<=[.!])(?<!\b[A-Z]\.[A-Z]\.)\s+(?=[A-Z(«"])/g;
	let start = e.offset;
	const cuts = [];
	for (let m; (m = re.exec(body));) if (m.index >= start) cuts.push([m.index, m.index + m[0].length]);
	cuts.push([body.length, body.length]);
	for (const [end, next] of cuts) {
		let s0 = start, raw = body.slice(start, end);
		const pre = raw.match(COMPUTED_PREFIX);
		if (pre && pre.index === 0) { s0 += pre[0].length; raw = raw.slice(pre[0].length); }
		const lead = raw.length - raw.trimStart().length; s0 += lead; raw = raw.trim();
		start = next;
		if (!raw) continue;
		raw = raw.replace(/\s*\(This day due to kshaya\)\.?$/, '');
		const and = raw.match(/^And:\s*/); if (and) { s0 += and[0].length; raw = raw.slice(and[0].length); }
		const sentence = applyAliases(raw).replace(/\s+/g, ' ').replace(/:\s+/g, ': ');
		if (!sentence || /^\((in|в) [^()]+\)\.?$/.test(sentence)) continue;
		if (COMPUTED.some((r) => r.test(sentence)) || ANNOTATION.some((r) => r.test(sentence)) || /^\(This day due to kshaya\)/.test(sentence)) continue;
		if (EKADASHI_NAME.test(sentence) && !/\b(appearance|disappearance|festival)\b/i.test(sentence)) continue;
		if (/^Vishnu-shrinkhala-yoga\.?$/.test(sentence)) continue; // computed by the engine
		const s1 = s0 + raw.length;
		const links = e.links.filter((l) => l.start < s1 && l.end > s0).map((l) => {
			const text = body.slice(Math.max(l.start, s0), Math.min(l.end, s1)).trim().replace(/^[\s.,:]+|[\s,:]+$/g, '');
			return { text, href: l.href };
		}).filter((l) => l.text);
		out.push({ sentence, key: eventKey(sentence), links });
	}
	return out;
}

// ---------------------------------------------------------------- match to the catalogue
const EVENTS = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8'));
const words = (s) => new Set(eventKey(s).split(' ').filter((w) => w.length > 2));
const sim = (a, b) => { const A = words(a), B = words(b); const i = [...A].filter((w) => B.has(w)).length; return i / Math.max(1, Math.min(A.size, B.size)); };
const report = { same: 0, reworded: [], linked: 0, unmatched: [], unseen: [] };
const seen = new Set();
const MASAS = ['Vishnu', 'Madhusudan', 'Trivikram', 'Vaman', 'Sridhar', 'Hrishikesh', 'Padmanabha', 'Damodar', 'Keshava', 'Narayana', 'Madhava', 'Govinda'];
/** Lunar date d tithis away (Gaudiya month: Krishna paksha, then Gaura paksha). */
function shift({ masa, paksha, tithiNumber }, d) {
	let i = (paksha === 'Gaura' ? 15 : 0) + tithiNumber - 1 + d, m = MASAS.indexOf(masa);
	if (i < 0) { i += 30; m = (m + 11) % 12; } else if (i >= 30) { i -= 30; m = (m + 1) % 12; }
	return { masa: MASAS[m], paksha: i >= 15 ? 'Gaura' : 'Krishna', tithiNumber: (i % 15) + 1 };
}
const sameDate = (ev, e, d = 0) => { const x = shift(e, d); return ev.basis === 'lunar' && ev.masa === x.masa && ev.paksha === x.paksha && ev.tithiNumber === x.tithiNumber; };
const norm = (s) => s.replace(/\.$/, '');
const keyOf = (ev) => [ev.en, ...(ev.otherWordings || [])].map(eventKey);

for (const e of entries) {
	for (const s of sentences(e)) {
		const pool = [0, -1, 1].flatMap((d) => EVENTS.filter((ev) => sameDate(ev, e, d)));
		const solar = EVENTS.filter((ev) => ev.basis !== 'lunar');
		let ev = pool.find((x) => keyOf(x).includes(s.key)) || solar.find((x) => keyOf(x).includes(s.key));
		let how = 'same';
		if (!ev) {
			const best = [...pool, ...solar].map((x) => ({ x, v: Math.max(...[x.en, ...(x.otherWordings || [])].map((w) => sim(w, s.sentence))) }))
				.sort((a, b) => b.v - a.v)[0];
			if (best && best.v >= 0.6) { ev = best.x; how = 'reworded'; }
		}
		if (!ev) { report.unmatched.push({ date: `${e.masa}${e.half ? ` (${e.half})` : ''} ${e.paksha} ${e.tithiNumber}`, sentence: s.sentence, links: s.links }); continue; }
		seen.add(ev.id);
		const tmpl = ev.template && s.sentence.replace(/\d+(?:st|nd|rd|th)/, '').length !== s.sentence.length;
		if (how === 'same' && norm(ev.en) !== norm(s.sentence) && !tmpl && !ev.template) how = 'reworded';
		if (how === 'same' && ev.en !== s.sentence) s.sentence = ev.en; // only the final period differs
		if (how === 'reworded' && !ev.template) {
			if (!report.reworded.some((r) => r.id === ev.id)) report.reworded.push({ id: ev.id, from: ev.en, to: s.sentence });
			if (APPLY) { ev.otherWordings = [...new Set([...(ev.otherWordings || []), ev.en])].filter((w) => w !== s.sentence); ev.en = s.sentence; }
		} else report.same++;
		if (s.links.length) {
			report.linked++;
			if (APPLY) {
				// links of a template event keep the template's number-free text
				ev.links = s.links.map((l) => ({ text: ev.template ? l.text.replace(/\b\d+(st|nd|rd|th)\b/, '{ordinal}').replace(/\b\d{3}\b/, '{n}') : l.text, href: l.href }));
			}
		}
		if (APPLY && gaurabda && ev.years && !ev.years.includes(gaurabda)) ev.years = [...ev.years, gaurabda].sort();
	}
}
for (const ev of EVENTS) if (!seen.has(ev.id) && (ev.years || []).includes(gaurabda) && !ev.retired && !ev.computed) report.unseen.push(`${ev.id} ${ev.en}`);

if (APPLY && ADD) {
	let n = Math.max(...EVENTS.map((e) => +e.id.slice(1)));
	for (const u of report.unmatched) {
		const [, masaH, h, paksha, t] = u.date.match(/^(\w+)(?: \((\d)\))? (\w+) (\d+)$/);
		const tithi = +t === 15 ? (paksha === 'Gaura' ? 'Purnima' : 'Amavasya') : TITHIS[+t - 1];
		EVENTS.push({ id: `E${String(++n).padStart(3, '0')}`, en: u.sentence, ru: null, basis: 'lunar', masa: masaH, paksha, tithi, tithiNumber: +t,
			...(h ? { half: +h } : {}), years: [gaurabda], ...(u.links.length ? { links: u.links } : {}) });
	}
}
if (APPLY) fs.writeFileSync(EVENTS_FILE, JSON.stringify(EVENTS, null, '\t') + '\n');

console.log(`Page: Gaurabda ${gaurabda}, ${entries.length} dated entries`);
console.log(`Sentences matching the catalogue wording: ${report.same}; with links: ${report.linked}`);
console.log(`\nReworded (${report.reworded.length}):`); report.reworded.forEach((r) => console.log(`  ${r.id}\n    was: ${r.from}\n    now: ${r.to}`));
console.log(`\nNot in the catalogue (${report.unmatched.length}):`); report.unmatched.forEach((u) => console.log(`  [${u.date}] ${u.sentence}`));
console.log(`\nCatalogue events of Gaurabda ${gaurabda} not on the page (${report.unseen.length}):`); report.unseen.forEach((u) => console.log('  ' + u));
if (!APPLY) console.log('\n(dry run: --apply writes data/events.json)');
