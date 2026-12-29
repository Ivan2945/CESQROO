import { riderKeyOf, horseKeyOf } from "@/lib/events/uniqueCounts";
import type { SeasonEvent } from "./calendar";

export type SeasonEntry = {
  id: string;
  event_id: string;
  club_id: string | null;
  rider_id: string | null;
  rider_name: string | null;
  horse_id: string | null;
  horse_name: string | null;
  height: string;
  days: string[] | null;
  status: string | null;
};

export type SeasonNoShow = { entry_id: string; height: string; day: string };

export type ShowStat = {
  event: SeasonEvent;
  starts: number;
  riders: number;
  horses: number;
  clubs: number;
  newRiders: number;
};

export type MatrixRow = { key: string; label: string; values: number[]; total: number; shows: number };

export type SeasonStats = {
  shows: ShowStat[];
  totals: { starts: number; riders: number; horses: number; clubs: number };
  byHeight: MatrixRow[];
  ridersByClub: MatrixRow[];
  riders: { key: string; name: string; club: string; attended: boolean[]; shows: number; starts: number }[];
};

export function computeSeasonStats(
  shows: SeasonEvent[],
  previousEventIds: Set<string>,
  entries: SeasonEntry[],
  noShows: SeasonNoShow[],
  heightOrder: string[],
  clubName: Map<string, string>
): SeasonStats {
  const absent = new Set(noShows.map((n) => `${n.entry_id}|${n.height}|${n.day}`));
  const starts = (e: SeasonEntry) => {
    if ((e.status ?? "active") === "cancelled") return 0;
    const days = Array.isArray(e.days) && e.days.length ? e.days : [""];
    return days.filter((d) => !absent.has(`${e.id}|${e.height}|${d}`)).length;
  };

  const seen = new Set<string>();
  const byEvent = new Map<string, SeasonEntry[]>();
  for (const e of entries) {
    if (starts(e) === 0) continue;
    if (previousEventIds.has(e.event_id)) seen.add(riderKeyOf(e.rider_id, e.rider_name));
    const list = byEvent.get(e.event_id) ?? [];
    list.push(e);
    byEvent.set(e.event_id, list);
  }

  const all = { riders: new Set<string>(), horses: new Set<string>(), clubs: new Set<string>() };
  const heights = new Map<string, number[]>();
  const clubs = new Map<string, Set<string>[]>();
  const riders = new Map<string, { name: string; club: string; attended: boolean[]; starts: number }>();
  let totalStarts = 0;

  const showStats = shows.map((event, i): ShowStat => {
    const now = { riders: new Set<string>(), horses: new Set<string>(), clubs: new Set<string>() };
    let count = 0;
    for (const e of byEvent.get(event.id) ?? []) {
      const n = starts(e);
      count += n;
      const rider = riderKeyOf(e.rider_id, e.rider_name);
      const horse = horseKeyOf(e.horse_id, e.horse_name);
      const club = (e.club_id && clubName.get(e.club_id)) || "Sin club";
      if (horse) now.horses.add(horse);
      if (e.club_id) now.clubs.add(e.club_id);
      const h = heights.get(e.height) ?? shows.map(() => 0);
      h[i] += n;
      heights.set(e.height, h);
      if (!rider) continue;
      now.riders.add(rider);
      const c = clubs.get(club) ?? shows.map(() => new Set<string>());
      c[i].add(rider);
      clubs.set(club, c);
      const r = riders.get(rider) ?? { name: "", club: "", attended: shows.map(() => false), starts: 0 };
      r.name = (e.rider_name || "—").toUpperCase();
      r.club = club;
      r.attended[i] = true;
      r.starts += n;
      riders.set(rider, r);
    }
    let fresh = 0;
    for (const r of now.riders) if (!seen.has(r)) fresh += 1;
    for (const r of now.riders) { seen.add(r); all.riders.add(r); }
    for (const h of now.horses) all.horses.add(h);
    for (const c of now.clubs) all.clubs.add(c);
    totalStarts += count;
    return { event, starts: count, riders: now.riders.size, horses: now.horses.size, clubs: now.clubs.size, newRiders: fresh };
  });

  const row = (key: string, values: number[], total: number): MatrixRow => ({
    key,
    label: key,
    values,
    total,
    shows: values.filter((v) => v > 0).length,
  });
  const orderOf = (h: string) => {
    const i = heightOrder.indexOf(h);
    return i < 0 ? 999 : i;
  };

  return {
    shows: showStats,
    totals: { starts: totalStarts, riders: all.riders.size, horses: all.horses.size, clubs: all.clubs.size },
    byHeight: [...heights.entries()]
      .map(([h, v]) => row(h, v, v.reduce((a, b) => a + b, 0)))
      .sort((a, b) => orderOf(a.key) - orderOf(b.key) || a.key.localeCompare(b.key, "es", { numeric: true })),
    ridersByClub: [...clubs.entries()]
      .map(([c, sets]) => row(c, sets.map((s) => s.size), new Set(sets.flatMap((s) => [...s])).size))
      .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, "es")),
    riders: [...riders.entries()]
      .map(([key, r]) => ({ key, ...r, shows: r.attended.filter(Boolean).length }))
      .sort((a, b) => b.shows - a.shows || a.name.localeCompare(b.name, "es")),
  };
}
