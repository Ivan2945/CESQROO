import { supabaseAdmin } from "@/lib/supabase/admin";
import { matchName, nameKey, type NamedItem } from "@/lib/memberships/bulkMatch";
import { riderName } from "@/lib/names";

export type CatalogKind = "club" | "rider" | "horse";
type Reason = "new" | "approx" | "other_club" | "ambiguous";

type ShowClub = { id: string; name: string | null; circuit_club_id: string | null };
type ShowRider = { id: string; first_name: string | null; last_name: string | null; full_name: string | null; circuit_rider_id: string | null };
type ShowHorse = { id: string; name: string | null; circuit_horse_id: string | null };
type Club = { id: string; name: string };
type Rider = { id: string; club_id: string; first_name: string | null; last_name: string | null; full_name: string | null };
type Horse = { id: string; club_id: string; name: string };
type Entry = { event_id: string; club_id: string | null; rider_id: string | null; horse_id: string | null };

type ReviewRow = {
  kind: CatalogKind;
  show_id: string;
  target_id: string | null;
  club_id: string | null;
  reason: Reason;
  typed_name: string;
  candidates: NamedItem[] | null;
  created_record: boolean;
  event_id: string | null;
};

export type LinkSummary = Record<CatalogKind, { linked: number; created: number; review: number }>;

const PAGE = 1000;

async function fetchAll<T>(table: string, cols: string, eq?: [string, string]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabaseAdmin.from(table).select(cols).range(from, from + PAGE - 1);
    if (eq) q = q.eq(eq[0], eq[1]);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function inChunks<T>(items: T[], size: number, fn: (x: T) => PromiseLike<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

function exactIndex<T extends { id: string }>(items: T[], name: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of items) {
    const k = nameKey(name(x));
    if (!k) continue;
    const arr = m.get(k) ?? [];
    arr.push(x);
    m.set(k, arr);
  }
  return m;
}

export async function linkCatalog(scope: { eventId?: string } = {}): Promise<LinkSummary> {
  const summary: LinkSummary = {
    club: { linked: 0, created: 0, review: 0 },
    rider: { linked: 0, created: 0, review: 0 },
    horse: { linked: 0, created: 0, review: 0 },
  };

  const entries = await fetchAll<Entry>("event_entries", "event_id, club_id, rider_id, horse_id", scope.eventId ? ["event_id", scope.eventId] : undefined);
  if (!entries.length) return summary;

  const clubOfShowRider = new Map<string, string>();
  const clubOfShowHorse = new Map<string, string>();
  const eventOf = new Map<string, string>();
  const showClubIds = new Set<string>();
  for (const e of entries) {
    if (e.club_id) showClubIds.add(e.club_id);
    if (e.rider_id && e.club_id && !clubOfShowRider.has(e.rider_id)) clubOfShowRider.set(e.rider_id, e.club_id);
    if (e.horse_id && e.club_id && !clubOfShowHorse.has(e.horse_id)) clubOfShowHorse.set(e.horse_id, e.club_id);
    for (const id of [e.club_id, e.rider_id, e.horse_id]) if (id && !eventOf.has(id)) eventOf.set(id, e.event_id);
  }

  const [showClubs, showRiders, showHorses, clubs, riders, horses, openReviews] = await Promise.all([
    fetchAll<ShowClub>("show_clubs", "id, name, circuit_club_id"),
    fetchAll<ShowRider>("show_riders", "id, first_name, last_name, full_name, circuit_rider_id"),
    fetchAll<ShowHorse>("show_horses", "id, name, circuit_horse_id"),
    fetchAll<Club>("clubs", "id, name"),
    fetchAll<Rider>("riders", "id, club_id, first_name, last_name, full_name"),
    fetchAll<Horse>("horses", "id, club_id, name"),
    fetchAll<{ id: string; kind: CatalogKind; show_id: string }>("catalog_review", "id, kind, show_id, resolved_at").then((r) =>
      (r as unknown as { id: string; kind: CatalogKind; show_id: string; resolved_at: string | null }[]).filter((x) => !x.resolved_at)
    ),
  ]);

  const reviewed = new Set(openReviews.map((r) => `${r.kind}:${r.show_id}`));
  const reviews: ReviewRow[] = [];
  const queue = (r: ReviewRow) => {
    if (reviewed.has(`${r.kind}:${r.show_id}`)) return;
    reviewed.add(`${r.kind}:${r.show_id}`);
    reviews.push(r);
    summary[r.kind].review += 1;
  };

  const circuitOfShowClub = new Map(showClubs.map((s) => [s.id, s.circuit_club_id]));
  const clubItems: NamedItem[] = clubs.map((c) => ({ id: c.id, name: c.name }));
  const clubLinks: { id: string; target: string }[] = [];
  const clubsToCreate: { show: ShowClub; key: string }[] = [];

  for (const s of showClubs) {
    if (!showClubIds.has(s.id) || s.circuit_club_id || !s.name?.trim()) continue;
    const m = matchName(s.name, clubItems);
    const ev = eventOf.get(s.id) ?? null;
    if (m.kind === "exact" || m.kind === "approx") {
      clubLinks.push({ id: s.id, target: m.id! });
      circuitOfShowClub.set(s.id, m.id!);
      summary.club.linked += 1;
      if (m.kind === "approx") queue({ kind: "club", show_id: s.id, target_id: m.id, club_id: m.id, reason: "approx", typed_name: s.name, candidates: m.candidates, created_record: false, event_id: ev });
    } else if (m.kind === "ambiguous") {
      queue({ kind: "club", show_id: s.id, target_id: null, club_id: null, reason: "ambiguous", typed_name: s.name, candidates: m.candidates, created_record: false, event_id: ev });
    } else {
      clubsToCreate.push({ show: s, key: nameKey(s.name) });
    }
  }

  const newClubByKey = new Map<string, string>();
  const uniqueNewClubs = [...new Map(clubsToCreate.map((c) => [c.key, c.show])).entries()];
  if (uniqueNewClubs.length) {
    const { data, error } = await supabaseAdmin
      .from("clubs")
      .insert(uniqueNewClubs.map(([, s]) => ({ name: s.name!.trim().replace(/\s+/g, " "), kind: "visitante" })))
      .select("id, name");
    if (error) throw new Error(`clubs: ${error.message}`);
    (data ?? []).forEach((c, i) => {
      newClubByKey.set(uniqueNewClubs[i][0], c.id as string);
      clubs.push({ id: c.id as string, name: c.name as string });
    });
    summary.club.created += uniqueNewClubs.length;
  }
  for (const c of clubsToCreate) {
    const target = newClubByKey.get(c.key)!;
    clubLinks.push({ id: c.show.id, target });
    circuitOfShowClub.set(c.show.id, target);
    summary.club.linked += 1;
    queue({ kind: "club", show_id: c.show.id, target_id: target, club_id: target, reason: "new", typed_name: c.show.name!, candidates: null, created_record: true, event_id: eventOf.get(c.show.id) ?? null });
  }
  await inChunks(clubLinks, 20, (l) => supabaseAdmin.from("show_clubs").update({ circuit_club_id: l.target }).eq("id", l.id));

  const ridersByClub = new Map<string, NamedItem[]>();
  for (const r of riders) {
    const arr = ridersByClub.get(r.club_id) ?? [];
    arr.push({ id: r.id, name: riderName(r) });
    ridersByClub.set(r.club_id, arr);
  }
  const riderExact = exactIndex(riders, (r) => riderName(r));
  const riderLinks: { id: string; target: string }[] = [];
  const riderTaken = new Set(showRiders.map((x) => x.circuit_rider_id).filter(Boolean) as string[]);
  const claimRider = (s: ShowRider, target: string, club: string | null, ev: string | null, name: string) => {
    if (riderTaken.has(target)) {
      const t = riders.find((x) => x.id === target);
      queue({ kind: "rider", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: t ? [{ id: t.id, name: riderName(t) }] : null, created_record: false, event_id: ev });
      return false;
    }
    riderTaken.add(target);
    riderLinks.push({ id: s.id, target });
    summary.rider.linked += 1;
    return true;
  };
  const ridersToCreate = new Map<string, { shows: ShowRider[]; club: string; name: string }>();

  for (const s of showRiders) {
    if (s.circuit_rider_id || !clubOfShowRider.has(s.id)) continue;
    const name = riderName(s);
    if (!name) continue;
    const club = circuitOfShowClub.get(clubOfShowRider.get(s.id)!) ?? null;
    const ev = eventOf.get(s.id) ?? null;
    if (club) {
      const m = matchName(name, ridersByClub.get(club) ?? []);
      if (m.kind === "exact" || m.kind === "approx") {
        if (claimRider(s, m.id!, club, ev, name) && m.kind === "approx")
          queue({ kind: "rider", show_id: s.id, target_id: m.id, club_id: club, reason: "approx", typed_name: name, candidates: m.candidates, created_record: false, event_id: ev });
        continue;
      }
      if (m.kind === "ambiguous") {
        queue({ kind: "rider", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: m.candidates, created_record: false, event_id: ev });
        continue;
      }
    }
    let global = riderExact.get(nameKey(name)) ?? [];
    if (!global.length) {
      const g = matchName(name, riders.map((x) => ({ id: x.id, name: riderName(x) })));
      if (g.kind === "approx" && g.id) global = riders.filter((x) => x.id === g.id);
      else if (g.kind === "ambiguous") global = riders.filter((x) => g.candidates.some((c) => c.id === x.id));
    }
    if (global.length === 1) {
      if (claimRider(s, global[0].id, club, ev, name))
        queue({ kind: "rider", show_id: s.id, target_id: global[0].id, club_id: club, reason: "other_club", typed_name: name, candidates: null, created_record: false, event_id: ev });
    } else if (global.length > 1) {
      queue({ kind: "rider", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: global.slice(0, 8).map((r) => ({ id: r.id, name: riderName(r) })), created_record: false, event_id: ev });
    } else if (club) {
      const k = `${club}|${nameKey(name)}`;
      const g = ridersToCreate.get(k) ?? { shows: [], club, name };
      g.shows.push(s);
      ridersToCreate.set(k, g);
    }
  }

  const riderGroups = [...ridersToCreate.values()];
  if (riderGroups.length) {
    const { data, error } = await supabaseAdmin
      .from("riders")
      .insert(
        riderGroups.map((g) => ({
          club_id: g.club,
          first_name: (g.shows[0].first_name ?? "").trim() || g.name.split(" ")[0],
          last_name: (g.shows[0].last_name ?? "").trim() || g.name.split(" ").slice(1).join(" "),
          full_name: g.name,
          status: "active",
        }))
      )
      .select("id");
    if (error) throw new Error(`riders: ${error.message}`);
    (data ?? []).forEach((row, i) => {
      const g = riderGroups[i];
      const [first, ...rest] = g.shows;
      riderTaken.add(row.id as string);
      riderLinks.push({ id: first.id, target: row.id as string });
      summary.rider.linked += 1;
      queue({ kind: "rider", show_id: first.id, target_id: row.id as string, club_id: g.club, reason: "new", typed_name: riderName(first), candidates: null, created_record: true, event_id: eventOf.get(first.id) ?? null });
      for (const s of rest)
        queue({ kind: "rider", show_id: s.id, target_id: null, club_id: g.club, reason: "ambiguous", typed_name: riderName(s), candidates: [{ id: row.id as string, name: g.name }], created_record: false, event_id: eventOf.get(s.id) ?? null });
    });
    summary.rider.created += riderGroups.length;
  }
  await inChunks(riderLinks, 20, (l) => supabaseAdmin.from("show_riders").update({ circuit_rider_id: l.target }).eq("id", l.id));

  const horsesByClub = new Map<string, NamedItem[]>();
  for (const h of horses) {
    const arr = horsesByClub.get(h.club_id) ?? [];
    arr.push({ id: h.id, name: h.name });
    horsesByClub.set(h.club_id, arr);
  }
  const horseExact = exactIndex(horses, (h) => h.name);
  const horseLinks: { id: string; target: string }[] = [];
  const horseTaken = new Set(showHorses.map((x) => x.circuit_horse_id).filter(Boolean) as string[]);
  const claimHorse = (s: ShowHorse, target: string, club: string | null, ev: string | null, name: string) => {
    if (horseTaken.has(target)) {
      const t = horses.find((x) => x.id === target);
      queue({ kind: "horse", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: t ? [{ id: t.id, name: t.name }] : null, created_record: false, event_id: ev });
      return false;
    }
    horseTaken.add(target);
    horseLinks.push({ id: s.id, target });
    summary.horse.linked += 1;
    return true;
  };
  const horsesToCreate = new Map<string, { shows: ShowHorse[]; club: string; name: string }>();

  for (const s of showHorses) {
    if (s.circuit_horse_id || !clubOfShowHorse.has(s.id)) continue;
    const name = (s.name ?? "").trim().replace(/\s+/g, " ");
    if (!name) continue;
    const club = circuitOfShowClub.get(clubOfShowHorse.get(s.id)!) ?? null;
    const ev = eventOf.get(s.id) ?? null;
    if (club) {
      const m = matchName(name, horsesByClub.get(club) ?? []);
      if (m.kind === "exact" || m.kind === "approx") {
        if (claimHorse(s, m.id!, club, ev, name) && m.kind === "approx")
          queue({ kind: "horse", show_id: s.id, target_id: m.id, club_id: club, reason: "approx", typed_name: name, candidates: m.candidates, created_record: false, event_id: ev });
        continue;
      }
      if (m.kind === "ambiguous") {
        queue({ kind: "horse", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: m.candidates, created_record: false, event_id: ev });
        continue;
      }
    }
    let global = horseExact.get(nameKey(name)) ?? [];
    if (!global.length) {
      const g = matchName(name, horses.map((x) => ({ id: x.id, name: x.name })));
      if (g.kind === "approx" && g.id) global = horses.filter((x) => x.id === g.id);
      else if (g.kind === "ambiguous") global = horses.filter((x) => g.candidates.some((c) => c.id === x.id));
    }
    if (global.length === 1) {
      if (claimHorse(s, global[0].id, club, ev, name))
        queue({ kind: "horse", show_id: s.id, target_id: global[0].id, club_id: club, reason: "other_club", typed_name: name, candidates: null, created_record: false, event_id: ev });
    } else if (global.length > 1) {
      queue({ kind: "horse", show_id: s.id, target_id: null, club_id: club, reason: "ambiguous", typed_name: name, candidates: global.slice(0, 8).map((h) => ({ id: h.id, name: h.name })), created_record: false, event_id: ev });
    } else if (club) {
      const k = `${club}|${nameKey(name)}`;
      const g = horsesToCreate.get(k) ?? { shows: [], club, name };
      g.shows.push(s);
      horsesToCreate.set(k, g);
    }
  }

  const horseGroups = [...horsesToCreate.values()];
  if (horseGroups.length) {
    const { data, error } = await supabaseAdmin
      .from("horses")
      .insert(horseGroups.map((g) => ({ club_id: g.club, name: g.name, status: "active" })))
      .select("id");
    if (error) throw new Error(`horses: ${error.message}`);
    (data ?? []).forEach((row, i) => {
      const g = horseGroups[i];
      const [first, ...rest] = g.shows;
      horseTaken.add(row.id as string);
      horseLinks.push({ id: first.id, target: row.id as string });
      summary.horse.linked += 1;
      queue({ kind: "horse", show_id: first.id, target_id: row.id as string, club_id: g.club, reason: "new", typed_name: (first.name ?? "").trim(), candidates: null, created_record: true, event_id: eventOf.get(first.id) ?? null });
      for (const s of rest)
        queue({ kind: "horse", show_id: s.id, target_id: null, club_id: g.club, reason: "ambiguous", typed_name: (s.name ?? "").trim(), candidates: [{ id: row.id as string, name: g.name }], created_record: false, event_id: eventOf.get(s.id) ?? null });
    });
    summary.horse.created += horseGroups.length;
  }
  await inChunks(horseLinks, 20, (l) => supabaseAdmin.from("show_horses").update({ circuit_horse_id: l.target }).eq("id", l.id));

  if (reviews.length) {
    for (let i = 0; i < reviews.length; i += 500) {
      const { error } = await supabaseAdmin.from("catalog_review").insert(reviews.slice(i, i + 500));
      if (error) throw new Error(`catalog_review: ${error.message}`);
    }
  }

  await syncRiderHorses(entries);

  return summary;
}

export async function syncRiderHorses(entries?: Entry[]) {
  const list = entries ?? (await fetchAll<Entry>("event_entries", "event_id, club_id, rider_id, horse_id"));
  const pairs = new Map<string, { rider: string; horse: string }>();
  for (const e of list) if (e.rider_id && e.horse_id) pairs.set(`${e.rider_id}|${e.horse_id}`, { rider: e.rider_id, horse: e.horse_id });
  if (!pairs.size) return;

  const [sr, sh, riders, horses] = await Promise.all([
    fetchAll<{ id: string; circuit_rider_id: string | null }>("show_riders", "id, circuit_rider_id"),
    fetchAll<{ id: string; circuit_horse_id: string | null }>("show_horses", "id, circuit_horse_id"),
    fetchAll<{ id: string; club_id: string }>("riders", "id, club_id"),
    fetchAll<{ id: string; club_id: string }>("horses", "id, club_id"),
  ]);
  const rMap = new Map(sr.map((r) => [r.id, r.circuit_rider_id]));
  const hMap = new Map(sh.map((h) => [h.id, h.circuit_horse_id]));
  const rClub = new Map(riders.map((r) => [r.id, r.club_id]));
  const hClub = new Map(horses.map((h) => [h.id, h.club_id]));

  const rows = new Map<string, { club_id: string; rider_id: string; horse_id: string }>();
  for (const p of pairs.values()) {
    const r = rMap.get(p.rider);
    const h = hMap.get(p.horse);
    if (!r || !h) continue;
    const club = rClub.get(r);
    if (!club || club !== hClub.get(h)) continue;
    rows.set(`${r}|${h}`, { club_id: club, rider_id: r, horse_id: h });
  }
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 500) {
    await supabaseAdmin.from("rider_horses").upsert(all.slice(i, i + 500), { onConflict: "club_id,rider_id,horse_id", ignoreDuplicates: true });
  }
}

export async function linkCatalogSafe(eventId: string) {
  try {
    await linkCatalog({ eventId });
  } catch (e) {
    console.error("[catalog link]", e instanceof Error ? e.message : e);
  }
}
