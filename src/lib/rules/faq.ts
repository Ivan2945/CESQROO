import faqData from "./data/faq.json";
import { tokens } from "./text";

export type FaqEntry = { id: string; q: string; a: string; source: string; keywords: string[] };

export const FAQ: FaqEntry[] = faqData as FaqEntry[];

export type FaqMatch = { entry: FaqEntry; score: number; coverage: number; entryCoverage: number; words: number };

type Indexed = { entry: FaqEntry; terms: Set<string>; qTerms: Set<string> };

let index: { items: Indexed[]; idf: Map<string, number>; maxIdf: number } | null = null;

function build() {
  const items = FAQ.map((entry) => {
    const qTerms = new Set(tokens(entry.q));
    const terms = new Set([...qTerms, ...tokens(entry.keywords.join(" "))]);
    return { entry, terms, qTerms };
  });
  const df = new Map<string, number>();
  for (const it of items) for (const t of it.terms) df.set(t, (df.get(t) ?? 0) + 1);
  const n = items.length;
  const idf = new Map<string, number>();
  for (const [t, f] of df) idf.set(t, Math.log(1 + n / f));
  return { items, idf, maxIdf: Math.log(1 + n) };
}

/** Ranks FAQ entries for a question. coverage = share of the question's (weighted) words found in the entry. */
/** prefixLast: treat the last word as unfinished (for suggestions while typing). */
export function matchFaq(question: string, limit = 5, prefixLast = false): FaqMatch[] {
  index ??= build();
  const { items, idf, maxIdf } = index;
  const q = [...new Set(tokens(question))];
  if (!q.length) return [];
  const w = (t: string) => idf.get(t) ?? maxIdf; // words no FAQ uses count fully against a match
  const qWeight = q.reduce((s, t) => s + w(t), 0);
  return items
    .map(({ entry, terms, qTerms }) => {
      const last = prefixLast && !/\s$/.test(question) ? q[q.length - 1] : null;
      const has = (t: string) => terms.has(t) || (t === last && t.length >= 3 && [...terms].some((x) => x.startsWith(t)));
      const hit = q.filter(has);
      const matched = hit.reduce((s, t) => s + w(t), 0);
      const coverage = matched / qWeight;
      const qw = [...qTerms].reduce((s, t) => s + w(t), 0) || 1;
      const entryCoverage = hit.filter((t) => qTerms.has(t)).reduce((s, t) => s + w(t), 0) / qw;
      return { entry, coverage, entryCoverage, words: q.length, score: 0.65 * coverage + 0.35 * entryCoverage };
    })
    .filter((m) => m.coverage > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Only answer straight from the FAQ when the match is clearly the same question. */
export function confidentFaq(matches: FaqMatch[]): FaqEntry | null {
  const [best, second] = matches;
  if (!best) return null;
  const margin = best.score - (second?.score ?? 0);
  // Same question, worded close to the FAQ.
  if (best.coverage >= 0.8 && best.entryCoverage >= 0.5 && margin >= 0.12) return best.entry;
  // Short question whose every word points to one entry, well ahead of the rest.
  if (best.coverage >= 0.99 && best.words >= 2 && margin >= 0.25) return best.entry;
  return null;
}

export function renderFaq(e: FaqEntry) {
  return `<faq id="${e.id}" fuente="${e.source}">\nPregunta: ${e.q}\nRespuesta: ${e.a}\n</faq>`;
}
