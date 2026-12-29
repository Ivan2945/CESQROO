// Championship standings — pure aggregation on top of the per-class engine.
// No I/O, no framework: feed it scored classes + a resolved standings rule and
// it returns ranked championships, one per (height × section).
//
// Per-class points come from the existing engine (scoreClass -> sectionPoints).
// This layers the SERIES rule on top:
//   * basis "class"      : rank the full section, every binomio scores.
//   * basis "registered" : keep only registered binomios, re-rank them.
//   * sections           : Abierta and Especial scored SEPARATELY; Libre only
//                          where neither is present (section_fallback).
//   * rider_points_heights: at these heights, the Abierta championship accrues
//                          to the RIDER, not the binomio (CESQROO 40/60/75).
//   * per_day_cap "first_class": a competitor scores only in its first class of
//                          the day. The cap KEY follows the entity — binomio for
//                          normal classes, rider for rider-scored ones — so a
//                          rider's first Abierta rider-class of the day is the
//                          only one that scores (second horse / later heights = 0).
//                          Within one class, "first" = lowest start number.
//
// Mini-series vs season is just a different resolved rule over a different scope
// of classes (one event vs every event in a series); see standingsData.ts.

import { scoreClass } from "./formats";
import { classPoints, isHorsConcoursSection } from "./points";
import type { ClassFormat, ScoreInput } from "./types";

export type PointsEntity = "binomio" | "rider" | "choice";
export type PointsEligibility = "all" | "zero" | "exclude";

export type StandingsRule = {
  eligibility: PointsEligibility;
  entity_by_height: Record<string, PointsEntity>;
  binomio_from?: Record<string, string>;
  sections: string[]; // scored separately, in this order
  section_fallback: string[]; // used at a height with none of `sections` present
  // When set, the authoritative map of which sections score at each height
  // (overrides sections/section_fallback). Keyed by height → scoring sections.
  points_sections_by_height?: Record<string, string[]>;
  per_day_cap: "first_class" | "none" | { max: number };
  participation_points?: boolean;
};

// A binomio's inputs for one class, plus the metadata standings need.
export type StandingEntryInput = ScoreInput & {
  binomioKey: string; // STABLE rider+horse identity (e.g. riderId::horseId)
  riderKey: string; // STABLE rider identity (e.g. riderId)
  registeredRider: boolean;
  registeredPair: boolean;
  startNo?: number; // running order within the class (for "first horse" tie-break)
  rider?: string;
  horse?: string;
  club?: string;
};

export type ClassForStandings = {
  eventId: string;
  height: string;
  day: string;
  date: string;
  order: number; // chronological order of this class within its day (0,1,2,…)
  format: ClassFormat;
  entries: StandingEntryInput[];
};

export type StandingRow = {
  key: string; // binomio key, or rider key for rider-scored championships
  riderKey: string;
  rider?: string;
  horse?: string; // the scoring horse (rider championships) or the binomio's horse
  club?: string;
  points: number;
  place: number; // ties share a place (standard competition ranking)
  attended: string[];
  breakdown: { eventId: string; height: string; day: string; order: number; points: number; counted: boolean; rank: number | null }[];
};

export type Championship = {
  height: string;
  section: string;
  entity: "rider" | "binomio";
  rows: StandingRow[];
};

// ---------------------------------------------------------------------------

export const COMBINED_LABEL = "General";
export const PARTICIPATION_LABEL = "Participación";

const strip = (e: StandingEntryInput): ScoreInput => ({ id: e.id, section: e.section, r1: e.r1, r2: e.r2 });

function sectionsForHeight(classes: ClassForStandings[], height: string, rule: StandingsRule): string[] {
  const present = new Set<string>();
  for (const c of classes) if (c.height === height) for (const e of c.entries) present.add(e.section);
  // A per-height scoring map is authoritative when provided.
  if (rule.points_sections_by_height) {
    return (rule.points_sections_by_height[height] ?? []).filter((s) => present.has(s));
  }
  const chosen = rule.sections.filter((s) => present.has(s));
  return chosen.length ? chosen : rule.section_fallback.filter((s) => present.has(s));
}

type Participation = {
  key: string;
  riderKey: string;
  entity: "rider" | "binomio";
  rider?: string;
  horse?: string;
  club?: string;
  eventId: string;
  height: string;
  section: string;
  day: string;
  order: number;
  points: number;
  rank: number | null;
  participation: boolean;
};

// Per-day cap. "first_class": for each KEY (binomio or rider), only its earliest
// participation of the day counts (lowest order = first class, then lowest start
// number within that class). "none": keep all.
function applyPerDayCap(parts: Participation[], rule: StandingsRule, firstByKeyDay: Map<string, number>): Set<number> {
  const counted = new Set<number>();
  if (rule.per_day_cap === "none") {
    parts.forEach((_, i) => counted.add(i));
    return counted;
  }
  if (rule.per_day_cap === "first_class") {
    // A competitor scores only in the FIRST championship class it actually rides
    // that day. "First" is computed over EVERY championship-height ride (even
    // sections that don't award points), so an earlier non-scoring ride (e.g.
    // Libre at a height whose points go to Abierta) still uses up the cap.
    parts.forEach((p, i) => {
      if (p.participation) {
        counted.add(i);
        return;
      }
      const first = firstByKeyDay.get(`${p.entity}|${p.key}|${p.eventId}|${p.day}`);
      if (first != null && p.order === first) counted.add(i);
    });
    return counted;
  }
  const groups = new Map<string, number[]>();
  parts.forEach((p, i) => {
    if (p.participation) {
      counted.add(i);
      return;
    }
    const k = `${p.key}|${p.eventId}|${p.day}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(i);
  });
  for (const idxs of groups.values()) {
    if (typeof rule.per_day_cap === "object" && "max" in rule.per_day_cap) {
      [...idxs].sort((a, b) => parts[a].order - parts[b].order).slice(0, rule.per_day_cap.max).forEach((i) => counted.add(i));
    } else {
      idxs.forEach((i) => counted.add(i));
    }
  }
  return counted;
}

function rankRows(rows: StandingRow[]): StandingRow[] {
  rows.sort((a, b) => b.points - a.points);
  let place = 0;
  let prev: number | null = null;
  rows.forEach((r, i) => {
    if (prev === null || r.points !== prev) {
      place = i + 1;
      prev = r.points;
    }
    r.place = place;
  });
  return rows;
}

export function computeStandings(classes: ClassForStandings[], rule: StandingsRule): Championship[] {
  const heights = [...new Set(classes.map((c) => c.height))];
  const sectionsByHeight = new Map(heights.map((h) => [h, sectionsForHeight(classes, h, rule)]));
  const scoresByRider = (cls: ClassForStandings, e: StandingEntryInput) => {
    const entity = rule.entity_by_height[cls.height] ?? "binomio";
    if (entity === "rider") return true;
    if (entity === "binomio") return false;
    const from = rule.binomio_from?.[e.riderKey];
    return !(from && from <= cls.date && from.slice(0, 4) === cls.date.slice(0, 4));
  };

  const poolsFor = (cls: ClassForStandings): { label: string; sections: string[] }[] => {
    if (cls.format.kind === "participation") {
      const sections = [...new Set(cls.entries.map((e) => e.section))].filter((s) => !isHorsConcoursSection(s));
      return rule.participation_points && sections.length ? [{ label: PARTICIPATION_LABEL, sections }] : [];
    }
    const scoring = sectionsByHeight.get(cls.height) ?? [];
    if (cls.format.combined && cls.format.bySection) {
      const mixed = scoring.filter((s) => cls.format.bySection![s]);
      return mixed.length ? [{ label: COMBINED_LABEL, sections: mixed }] : [];
    }
    return scoring.map((s) => ({ label: s, sections: [s] }));
  };

  // 1) Per (class × scored-section × entry) participation records.
  const parts: Participation[] = [];
  const rides = new Map<string, Set<string>>();
  const noteRide = (height: string, section: string, key: string, eventId: string) => {
    const k = `${height}|${section}|${key}`;
    (rides.get(k) ?? rides.set(k, new Set()).get(k)!).add(eventId);
  };
  const labelsByHeight = new Map<string, string[]>();
  for (const cls of classes) {
    for (const { label: section, sections: poolSections } of poolsFor(cls)) {
      const byRider = (e: StandingEntryInput) => scoresByRider(cls, e);
      const inSection = cls.entries.filter((e) => poolSections.includes(e.section));
      if (inSection.length === 0) continue;
      for (const e of inSection) {
        if (["NP", "FC", "T"].includes(e.r1?.status ?? "OK")) continue;
        noteRide(cls.height, section, e.binomioKey, cls.eventId);
        noteRide(cls.height, section, e.riderKey, cls.eventId);
      }

      const eligible = (e: StandingEntryInput) =>
        rule.eligibility === "all" || (byRider(e) ? e.registeredRider : e.registeredPair);
      const rankPool = rule.eligibility === "exclude" ? inSection.filter(eligible) : inSection;
      if (rankPool.length === 0) continue;

      const scored = scoreClass(cls.format, rankPool.map(strip));
      const pts = classPoints(cls.format, cls.format.combined ? scored.map((r) => ({ ...r, section })) : scored);
      const labels = labelsByHeight.get(cls.height) ?? labelsByHeight.set(cls.height, []).get(cls.height)!;
      if (!labels.includes(section)) labels.push(section);
      const rankById = new Map(scored.map((s) => [s.id, s.rankSection ?? null])); // entryId -> section placing
      for (const e of rankPool) {
        if (!eligible(e)) continue;
        const p = pts.get(e.id);
        if (p == null || (cls.format.kind === "participation" && p === 0)) continue;
        const rider = byRider(e);
        parts.push({
          key: rider ? e.riderKey : e.binomioKey,
          riderKey: e.riderKey,
          entity: rider ? "rider" : "binomio",
          rider: e.rider,
          horse: e.horse,
          club: e.club,
          eventId: cls.eventId,
          height: cls.height,
          section,
          day: cls.day,
          order: cls.order * 10000 + (e.startNo ?? 9999),
          points: p,
          rank: rankById.get(e.id) ?? null,
          participation: cls.format.kind === "participation",
        });
      }
    }
  }

  // 2) Per-day cap (keyed by entity, across heights/sections within that entity).
  // First, the earliest championship ride per entity per day — over EVERY ride at
  // a championship height (any section, excluding NP), not just scoring sections —
  // so a non-scoring earlier ride still counts as "the first class of the day".
  const firstByKeyDay = new Map<string, number>();
  const noteFirst = (entity: "rider" | "binomio", key: string, day: string, order: number) => {
    const k = `${entity}|${key}|${day}`;
    const cur = firstByKeyDay.get(k);
    if (cur == null || order < cur) firstByKeyDay.set(k, order);
  };
  for (const c of classes) {
    if (c.format.kind === "participation") continue;
    if ((sectionsByHeight.get(c.height) ?? []).length === 0) continue; // non-championship height
    for (const e of c.entries) {
      if (e.r1?.status === "NP") continue; // didn't actually compete → doesn't use the cap
      const order = c.order * 10000 + (e.startNo ?? 9999);
      noteFirst("binomio", e.binomioKey, `${c.eventId}|${c.day}`, order);
      noteFirst("rider", e.riderKey, `${c.eventId}|${c.day}`, order);
    }
  }
  const counted = applyPerDayCap(parts, rule, firstByKeyDay);
  const firstInClass = new Map<string, number>();
  parts.forEach((p) => {
    if (p.entity !== "rider") return;
    const k = `${p.key}|${p.eventId}|${p.day}|${p.height}`;
    const cur = firstInClass.get(k);
    if (cur == null || p.order < cur) firstInClass.set(k, p.order);
  });
  parts.forEach((p, i) => {
    if (p.entity === "rider" && firstInClass.get(`${p.key}|${p.eventId}|${p.day}|${p.height}`) !== p.order) counted.delete(i);
  });

  // 3) Group by (height × section), sum counted points per key.
  const groups = new Map<string, Map<string, StandingRow>>();
  const groupEntity = new Map<string, "rider" | "binomio">();
  parts.forEach((p, i) => {
    const gk = `${p.height}|${p.section}`;
    if (p.entity === "rider" || !groupEntity.has(gk)) groupEntity.set(gk, p.entity);
    const rows = groups.get(gk) ?? groups.set(gk, new Map()).get(gk)!;
    const row =
      rows.get(p.key) ??
      rows.set(p.key, { key: p.key, riderKey: p.riderKey, rider: p.rider, horse: p.entity === "rider" ? undefined : p.horse, club: p.club, points: 0, place: 0, attended: [...(rides.get(`${gk}|${p.key}`) ?? [])], breakdown: [] }).get(p.key)!;
    const isCounted = counted.has(i);
    row.breakdown.push({ eventId: p.eventId, height: p.height, day: p.day, order: p.order, points: p.points, counted: isCounted, rank: p.rank });
    if (isCounted) {
      row.points += p.points;
      if (p.entity === "rider") row.horse = p.horse; // show the horse they scored on
      if (!row.club) row.club = p.club;
    }
  });

  // 4) One ranked championship per (height × section), in a stable order.
  const out: Championship[] = [];
  for (const h of heights) {
    for (const section of labelsByHeight.get(h) ?? []) {
      const gk = `${h}|${section}`;
      const rows = groups.get(gk);
      if (rows) out.push({ height: h, section, entity: groupEntity.get(gk) ?? "binomio", rows: rankRows([...rows.values()]) });
    }
  }
  out.sort((a, b) => a.height.localeCompare(b.height, undefined, { numeric: true }) || a.section.localeCompare(b.section));
  return out;
}
