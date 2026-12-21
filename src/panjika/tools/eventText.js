/** Text helpers shared by the event extractor and the festival tests: cleaning, sentence split, event keys. */

export const clean = (s) => (s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
	.replace(/([a-z])\.?kshaya\)\)\.?/g, '$1 (because tithi is short (kshaya)).') // mangled "…Acharyakshaya))" in some source lines
	.replace(/\s+/g, ' ').trim();
export const splitSentences = (s) => clean(s).split(/(?<=[.!])(?<!\b[A-ZА-Я]\.[A-ZА-Я]\.)\s+(?=[A-ZА-ЯЁ(«"])/).filter(Boolean);

export const SHIFT_NOTE = /\s*\((?:because|due to) [^()]*(?:\([^()]*\))?[^()]*\)/i; // "(because dvitiya tithi is short (kshaya))"
export const IN_CITY = /\s*\((?:in|в) [^()]+\)/gi;
const PARENS = /\s*\([^()]*(?:\([^()]*\))?[^()]*\)/g;

/** Key used to recognise the same event across years, cities and small wording changes. */
export const eventKey = (s) => s.replace(PARENS, '').replace(/\d+(?:st|nd|rd|th)?/g, '#')
	.toLowerCase().replace(/[^a-z#]+/g, ' ').trim();

/** Sentences computed by the engine, not stored. */
export const COMPUTED = [
	/^paran\b/i, /\bparan between\b/i, /^fast\.?$/i, /^fast \((in|в) /i, /^no fast today/i,
	/mahadvadashi\.?$/i, /^fast for (vishnu|vamanadev)/i, /^\(due to kshaya\)\.?$/i
];
/** Computed phrase that can prefix a real event in the same sentence. */
export const COMPUTED_PREFIX = /^fast today(?: \((?:in|в) [^()]+\))?,? because ekadashi was short \(kshaya\)\.?\s*/i;
/** Sentences that annotate the previous event on the same day. */
export const ANNOTATION = [/^fast until/i, /^total fast/i, /^\(optional fast\)/i, /^fasting /i];
/** Wording fixes applied before keying: typos and renamed wordings in the source. */
const ALIASES = [
	[/Gabh Goswamiastinemi/g, 'Gabhastinemi'],
	[/Srila Gadadhar Pandit Goswami\b/g, 'Srila Gadadhar Pandit'],
	[/\bTridnadi\b/g, 'Tridandi']
];
export const applyAliases = (s) => ALIASES.reduce((t, [p, r]) => t.replace(p, r), s);
export const EKADASHI_NAME = /^(?:Sri\s+)?([\w\s-]+?)\s+Ekadashi\.?$/i;

/** Event sentences of one calendar line, after removing computed text: [{ sentence, key }]. */
export function eventSentences(line) {
	const out = [];
	for (const raw of splitSentences(line)) {
		const sentence = applyAliases(raw.replace(COMPUTED_PREFIX, '').trim());
		if (!sentence || COMPUTED.some((r) => r.test(sentence)) || ANNOTATION.some((r) => r.test(sentence))) continue;
		if (EKADASHI_NAME.test(sentence) && !/\b(appearance|disappearance|festival)\b/i.test(sentence)) continue;
		const key = eventKey(sentence);
		if (key) out.push({ sentence, key });
	}
	return out;
}
