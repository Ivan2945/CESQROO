import { levenshtein } from "@/lib/labs/cogginsMatch";
import { normalizeName } from "@/lib/labs/cogginsSenasica";

export type NamedItem = { id: string; name: string };
export type NameMatch = {
  id: string | null;
  kind: "exact" | "approx" | "ambiguous" | "new";
  candidates: NamedItem[];
};

function tokensKey(s: string) {
  return normalizeName(s).split(" ").filter(Boolean).sort().join(" ");
}

function compact(s: string) {
  return normalizeName(s).replace(/\s+/g, "");
}

export function nameKey(s: string) {
  return tokensKey(s);
}

export function matchName(name: string, items: NamedItem[]): NameMatch {
  const key = tokensKey(name);
  const c = compact(name);
  if (!key) return { id: null, kind: "new", candidates: [] };

  const exact = items.filter((i) => tokensKey(i.name) === key || compact(i.name) === c);
  if (exact.length === 1) return { id: exact[0].id, kind: "exact", candidates: [] };
  if (exact.length > 1) return { id: null, kind: "ambiguous", candidates: exact.slice(0, 8) };

  const tol = c.length >= 8 ? 2 : c.length >= 5 ? 1 : 0;
  const sortedC = key.replace(/\s+/g, "");
  const scored: { i: NamedItem; d: number }[] = [];
  for (const i of items) {
    const ic = compact(i.name);
    const isc = tokensKey(i.name).replace(/\s+/g, "");
    let d = Math.min(levenshtein(c, ic), levenshtein(sortedC, isc));
    const ik = tokensKey(i.name).split(" ");
    const nk = key.split(" ");
    const subset = nk.length >= 2 && ik.length >= 2 && (nk.every((t) => ik.includes(t)) || ik.every((t) => nk.includes(t)));
    if (subset) d = Math.min(d, tol || 1);
    if (d <= (tol || (subset ? 1 : 0)) && d > 0) scored.push({ i, d });
  }
  scored.sort((a, b) => a.d - b.d);
  if (!scored.length) return { id: null, kind: "new", candidates: [] };
  const best = scored.filter((s) => s.d === scored[0].d).map((s) => s.i);
  if (best.length === 1) return { id: best[0].id, kind: "approx", candidates: scored.slice(0, 8).map((s) => s.i) };
  return { id: null, kind: "ambiguous", candidates: scored.slice(0, 8).map((s) => s.i) };
}

export function splitFullName(full: string) {
  const parts = full.trim().replace(/\s+/g, " ").split(" ");
  return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") };
}
