/**
 * Festival module: civil dates of the events in data/events.json for any period.
 *
 * Festivals follow Nabadwip (the published calendars give every city the Nabadwip date):
 *   lunar      the day whose Nabadwip sunrise (SS) falls in the event's tithi of the event's Gaudiya month;
 *              if the tithi contains no sunrise (kshaya), the next day ("because … tithi is short (kshaya)");
 *              if it contains two sunrises, the first
 *   solar      offset from Magha 1 (first day of the Bengali solar month Magha, sankranti.js)
 *   gregorian  fixed month-day
 * Multi-day events (days > 1) continue on the following days. Year-count events get their number filled in.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as SS from './astro/suryaSiddhanta.js';
import { tithiTransitions } from './tithi.js';
import { gaudiyaMonth } from './masa.js';
import { solarMonthStart } from './sankranti.js';
import { jdFromISO, jdToDate } from './time.js';
import { PANJIKA_REF } from './tithi.js';
import { computeEkadashis } from './ekadashi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const EVENTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/events.json'), 'utf8'));

const NAB = PANJIKA_REF; // Nabadwip
const istISO = (jd) => jdToDate(jd + NAB.utcOffsetHours / 24).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/**
 * Events counted in days from another observance instead of from their own tithi (checked on Gaurabda 538–541).
 * anchor: 'event:<regex on en>' (another catalogue event) or 'ekadashi:<name>' (Nabadwip fast day of that Ekadashi).
 */
const ANCHORED_RULES = [
	{ match: /^Hera Panchami/, anchor: 'event:^Ratha Yatra of Sri Jagannathdev', offset: 4 },
	{ match: /^Sri Sri Laksmi Vijay/, anchor: 'event:^Ratha Yatra of Sri Jagannathdev', offset: 4 },
	{ match: /^Punar Yatra of Sri Jagannathdev/, anchor: 'event:^Ratha Yatra of Sri Jagannathdev', offset: 8 },
	{ match: /^Adhivas festival of Sri Nabadwip Dham Parikrama/, anchor: 'ekadashi:Amalaki Ekadashi', offset: -1 },
	{ match: /^Beginning of annual seven day festival/, anchor: 'ekadashi:Amalaki Ekadashi', offset: -1 },
	{ match: /^Sri Nabadwip Dham Parikrama begins/, anchor: 'ekadashi:Amalaki Ekadashi', offset: 0 },
	{ match: /^Parikrama of Sri Ishodyan/, anchor: 'ekadashi:Amalaki Ekadashi', offset: 0 },
	{ match: /^Parikrama of Praudha Maya/, anchor: 'ekadashi:Amalaki Ekadashi', offset: 1 },
	{ match: /^Parikrama of Sri Godrumadwip/, anchor: 'ekadashi:Amalaki Ekadashi', offset: 2 },
	{ match: /^Parikrama of Sri Koladwip/, anchor: 'event:^Divine appearance of Sri Gauranga', offset: -1 }
];

/**
 * Events observed on the day their tithi covers a part of the day other than sunrise.
 * aparahna = afternoon, the 4th fifth of daytime. First such day; if none, the normal (sunrise) day.
 * Chandan Yatra (Madhusudan Gaura Tritiya): matches all four published years (2023–2026).
 */
const TIME_RULES = [
	{ match: /Chandan Yatra/, at: 'aparahna', tithiNumber: 3 } // catalogue has Dvitiya (its usual published day)
];
const DAY_PARTS = { aparahna: [0.6, 0.8] };

/** Solar events: days relative to Magha 1 (fitted on Gaurabda 539–541; 2024 published one day earlier). */
const SOLAR_RULES = [
	{ match: /leaves Nabadwip in the night to go to Katwa/, offsetFromMagha1: -2 },
	{ match: /Remembrance of Sriman Mahaprabhu's sannyas-lila/, offsetFromMagha1: 0 }
];

function nabSunrise(iso) {
	return SS.sunrise(jdFromISO(iso), NAB.lat, NAB.lon).jdUT;
}
/** First Nabadwip civil day whose sunrise is at or after jd. */
function firstDayAfter(jd) {
	let iso = addDays(istISO(jd), -1);
	while (nabSunrise(iso) < jd) iso = addDays(iso, 1);
	return iso;
}

/** Makar Sankranti (Sun enters sidereal Capricorn) in the given Gregorian year: panjika-clock instant (JD UT). */
export const makarSankranti = (year) => solarMonthStart(9, `${year}-01-01`).sankranti;
/** Magha 1 by the Bengal rule (sankranti.js): the day after the sankranti, or the day after next from the two-danda midnight on. */
export const magha1 = (year) => solarMonthStart(9, `${year}-01-01`).start;

/**
 * Lunar day table for a period: for every tithi interval, its Gaudiya month and observance day at Nabadwip.
 * @returns {Map<string, string[]>} "masa|paksha|n" → observance dates (several when a period spans years)
 */
function lunarTable(fromISO, toISO) {
	const tr = tithiTransitions(jdFromISO(fromISO) - 40, jdFromISO(toISO) + 40, 'ss');
	const table = new Map();
	for (let k = 1; k < tr.length; k++) {
		const start = tr[k - 1].endJD, end = tr[k].endJD, tithi = tr[k].tithi;
		const m = gaudiyaMonth((start + end) / 2);
		const n = tithi === 29 ? 15 : (tithi % 15) + 1;
		const first = firstDayAfter(start);
		const kshaya = nabSunrise(first) >= end;
		const day = kshaya ? first : first; // first sunrise in the tithi, or (kshaya) the first day after it
		const key = `${m.masa}|${m.paksha}|${n}`;
		if (!table.has(key)) table.set(key, []);
		table.get(key).push({ date: day, kshaya, start, end });
	}
	return table;
}

const ordinal = (n) => {
	const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
	return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
function fillTemplate(ev, date) {
	if (!ev.template) return ev.en;
	const n = ev.countBase.n + (+date.slice(0, 4) - ev.countBase.year);
	return ev.template.replace('{ordinal}', ordinal(n)).replace('{n}', String(n));
}

/** Links of an event, with a template's number filled in the linked text. */
function fillLinks(ev, date) {
	if (!ev.template) return ev.links;
	const n = ev.countBase.n + (+date.slice(0, 4) - ev.countBase.year);
	return ev.links.map((l) => ({ ...l, text: l.text.replace('{ordinal}', ordinal(n)).replace('{n}', String(n)) }));
}

/**
 * Events falling in [fromISO, toISO] (inclusive), sorted by date.
 * The date is the same for every city (Nabadwip date), so no place argument is needed.
 * @param {object} [opts] { bija }
 * @returns {{date: string, id: string, en: string, ru: string|null, basis: string, notes?: string[], kshaya?: true}[]}
 */
export function computeFestivals(fromISO, toISO, opts = {}) {
	SS.setBija(opts.bija ?? SS.MADAN_GUPTA_BIJA);
	const table = lunarTable(fromISO, toISO);
	const out = [];
	const push = (ev, date, extra = {}) => {
		for (let d = 0; d < (ev.days || 1); d++) {
			const iso = addDays(date, d);
			if (iso < fromISO || iso > toISO) continue;
			out.push({ date: iso, id: ev.id, en: fillTemplate(ev, iso), ru: ev.ru, basis: ev.basis,
				...(ev.notes ? { notes: ev.notes } : {}), ...(ev.links ? { links: fillLinks(ev, iso) } : {}), ...(d ? { day: d + 1 } : {}), ...extra });
		}
	};
	const lunarDates = (ev) => (table.get(`${ev.masa}|${ev.paksha}|${ev.tithiNumber}`) || []);
	let nabEkadashis = null;
	const anchorDates = (anchor) => {
		const [kind, what] = anchor.split(/:(.+)/);
		if (kind === 'event') {
			const a = EVENTS.find((e) => new RegExp(what).test(e.en));
			return a ? lunarDates(a).map((t) => t.date) : [];
		}
		nabEkadashis ??= computeEkadashis('nabadwip', addDays(fromISO, -40), addDays(toISO, 40), opts);
		return nabEkadashis.filter((e) => e.name === what).map((e) => e.fastDate);
	};
	for (const ev of EVENTS) {
		if (ev.retired || ev.computed) continue; // no longer published / produced by another module
		const rule = ANCHORED_RULES.find((r) => r.match.test(ev.en));
		if (rule) {
			for (const d of anchorDates(rule.anchor)) push(ev, addDays(d, rule.offset), { anchoredTo: rule.anchor, offset: rule.offset });
			continue;
		}
		const timeRule = TIME_RULES.find((r) => r.match.test(ev.en));
		if (ev.basis === 'lunar' && timeRule) {
			const [f0, f1] = DAY_PARTS[timeRule.at];
			for (const t of lunarDates({ ...ev, tithiNumber: timeRule.tithiNumber ?? ev.tithiNumber })) {
				const candidates = [addDays(istISO(t.start), 0), addDays(istISO(t.start), 1)];
				const day = candidates.find((iso) => {
					const sr = nabSunrise(iso), st = SS.sunset(jdFromISO(iso), NAB.lat, NAB.lon).jdUT;
					return t.start < sr + (st - sr) * f1 && t.end > sr + (st - sr) * f0;
				});
				push(ev, day ?? t.date, { rule: timeRule.at });
			}
		} else if (ev.basis === 'lunar' && /^(Sri Rama Navami|Appearance at noon of Sri Ramachandra)/.test(ev.en)) {
			// Rama Navami (fast until noon): a kshaya Navami normally moves to the next day, but if the Ekadashi fast
			// then falls on the day right after it, Rama Navami is kept on the Ashtami day instead, so the Navami fast
			// does not run straight into the Ekadashi fast (valakhilya.github.io/b_a_dandi/posts/gvc; e.g. 2037, 2038).
			for (const t of lunarDates(ev)) {
				if (t.kshaya && anchorDates('ekadashi:Kamada Ekadashi').includes(addDays(t.date, 1))) push(ev, addDays(t.date, -1), { kshaya: true, rule: 'kshaya navami before pure ekadashi' });
				else push(ev, t.date, t.kshaya ? { kshaya: true } : {});
			}
		} else if (ev.basis === 'lunar') {
			for (const t of lunarDates(ev)) push(ev, t.date, t.kshaya ? { kshaya: true } : {});
		} else if (ev.basis === 'gregorian') {
			for (let y = +fromISO.slice(0, 4); y <= +toISO.slice(0, 4); y++) push(ev, `${y}-${ev.gregorian}`);
		} else if (ev.basis === 'solar') {
			const rule = SOLAR_RULES.find((r) => r.match.test(ev.en));
			if (!rule) continue;
			for (let y = +fromISO.slice(0, 4); y <= +toISO.slice(0, 4) + 1; y++) push(ev, addDays(magha1(y), rule.offsetFromMagha1));
		}
	}
	return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
