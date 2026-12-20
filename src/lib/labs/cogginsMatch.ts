import { normalizeName, type ParsedCoggins } from "./cogginsSenasica";
import { isTracked } from "@/lib/recordStatus";

export type HorseLite = { id: string; name: string; microchip: string | null; status: string | null };
export type Candidate = { id: string; name: string; microchip: string | null };
export type MatchFlag = "chip_aprox" | "nombre_aprox" | "chip_distinto";

export type MatchOutcome = {
  horse_id: string | null;
  match_kind: "matched" | "ambiguous" | "unmatched";
  candidates: Candidate[] | null;
  flags: MatchFlag[];
};

function digits(s: string | null | undefined) {
  return (s ?? "").replace(/\D+/g, "");
}

function compact(s: string) {
  return normalizeName(s).replace(/\s+/g, "");
}

export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const cand = (h: HorseLite): Candidate => ({ id: h.id, name: h.name, microchip: h.microchip });

function preferActive(list: HorseLite[]) {
  if (list.length <= 1) return list;
  const active = list.filter((h) => isTracked(h.status));
  return active.length === 1 ? active : list;
}

function byChip(chip: string, horses: HorseLite[]) {
  const exact = horses.filter((h) => digits(h.microchip) === chip);
  if (exact.length) return { list: preferActive(exact), approx: false };

  const tolerance = chip.length >= 14 ? 2 : 1;
  let best = Infinity;
  let list: HorseLite[] = [];
  for (const h of horses) {
    const hc = digits(h.microchip);
    if (hc.length < 9 || Math.abs(hc.length - chip.length) > 1) continue;
    const d = levenshtein(chip, hc);
    if (d > tolerance) continue;
    if (d < best) {
      best = d;
      list = [h];
    } else if (d === best) list.push(h);
  }
  return { list: preferActive(list), approx: true };
}

function byName(name: string, horses: HorseLite[]) {
  const n = normalizeName(name);
  const c = compact(name);
  if (!c) return { list: [] as HorseLite[], approx: false };

  const exact = horses.filter((h) => normalizeName(h.name) === n || compact(h.name) === c);
  if (exact.length) return { list: preferActive(exact), approx: false };

  const tolerance = c.length >= 8 ? 2 : c.length >= 5 ? 1 : 0;
  const scored: { h: HorseLite; d: number }[] = [];
  for (const h of horses) {
    const hc = compact(h.name);
    if (!hc) continue;
    let d = levenshtein(c, hc);
    if (d > tolerance && c.length >= 5 && hc.length >= 5 && (hc.includes(c) || c.includes(hc))) d = tolerance;
    if (d <= tolerance && tolerance > 0) scored.push({ h, d });
  }
  scored.sort((x, y) => x.d - y.d);
  const best = scored.length ? scored[0].d : Infinity;
  return { list: preferActive(scored.filter((s) => s.d === best).map((s) => s.h)), approx: true };
}

export function matchCoggins(row: ParsedCoggins, horses: HorseLite[]): MatchOutcome {
  if (row.chip) {
    const r = byChip(row.chip, horses);
    if (r.list.length === 1) {
      return { horse_id: r.list[0].id, match_kind: "matched", candidates: null, flags: r.approx ? ["chip_aprox"] : [] };
    }
    if (r.list.length > 1) {
      return { horse_id: null, match_kind: "ambiguous", candidates: r.list.slice(0, 10).map(cand), flags: [] };
    }
  }

  if (row.name) {
    const r = byName(row.name, horses);
    if (r.list.length === 1) {
      const h = r.list[0];
      const flags: MatchFlag[] = r.approx ? ["nombre_aprox"] : [];
      if (row.chip && digits(h.microchip) && digits(h.microchip) !== row.chip) flags.push("chip_distinto");
      return { horse_id: h.id, match_kind: "matched", candidates: null, flags };
    }
    if (r.list.length > 1) {
      return { horse_id: null, match_kind: "ambiguous", candidates: r.list.slice(0, 10).map(cand), flags: [] };
    }
  }

  return { horse_id: null, match_kind: "unmatched", candidates: null, flags: [] };
}
