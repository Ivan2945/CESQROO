import { supabaseAdmin } from "@/lib/supabase/admin";

export type EventForMembership = {
  id: string;
  series_id?: string | null;
  saturday_date?: string | null;
  sunday_date?: string | null;
};

export type EntryForMembership = {
  id: string;
  rider_id: string | null;
  horse_id?: string | null;
  height: string;
  section?: string;
};

type MembershipRow = {
  rider_id: string;
  registered_on: string;
  circuit_membership_horses: { horse_id: string; status: string; added_on: string }[] | null;
};

export async function memberEntryIds(
  event: EventForMembership,
  entries: EntryForMembership[],
  isExempt: (e: EntryForMembership) => boolean = () => false
): Promise<Set<string>> {
  return (await memberEntryInfo(event, entries, isExempt)).ids;
}

export async function memberEntryInfo(
  event: EventForMembership,
  entries: EntryForMembership[],
  isExempt: (e: EntryForMembership) => boolean = () => false
): Promise<{ applies: boolean; ids: Set<string> }> {
  const out = new Set<string>();
  if (!event.series_id) return { applies: false, ids: out };

  const date = event.saturday_date || event.sunday_date || new Date().toISOString().slice(0, 10);
  const year = Number(date.slice(0, 4));

  const { data: season } = await supabaseAdmin
    .from("circuit_seasons")
    .select("id")
    .eq("series_id", event.series_id)
    .eq("season", year)
    .maybeSingle();
  if (!season) return { applies: false, ids: out };
  if (!entries.length) return { applies: true, ids: out };

  const riderIds = [...new Set(entries.map((e) => e.rider_id).filter(Boolean))] as string[];
  const horseIds = [...new Set(entries.map((e) => e.horse_id).filter(Boolean))] as string[];
  if (!riderIds.length) return { applies: true, ids: out };

  const [{ data: sr }, { data: sh }] = await Promise.all([
    supabaseAdmin.from("show_riders").select("id, circuit_rider_id").in("id", riderIds),
    horseIds.length
      ? supabaseAdmin.from("show_horses").select("id, circuit_horse_id").in("id", horseIds)
      : Promise.resolve({ data: [] as { id: string; circuit_horse_id: string | null }[] }),
  ]);
  const masterRider = new Map((sr ?? []).map((r) => [r.id as string, r.circuit_rider_id as string | null]));
  const masterHorse = new Map((sh ?? []).map((h) => [h.id as string, h.circuit_horse_id as string | null]));

  const masterRiderIds = [...new Set([...masterRider.values()].filter(Boolean))] as string[];
  if (!masterRiderIds.length) return { applies: true, ids: out };

  const { data: members } = await supabaseAdmin
    .from("circuit_memberships")
    .select("rider_id, registered_on, circuit_membership_horses ( horse_id, status, added_on )")
    .eq("season_id", season.id)
    .eq("status", "active")
    .lte("registered_on", date)
    .in("rider_id", masterRiderIds);

  const byRider = new Map<string, Set<string>>();
  for (const m of (members ?? []) as MembershipRow[]) {
    const horses = new Set(
      (m.circuit_membership_horses ?? []).filter((h) => h.status === "active" && h.added_on <= date).map((h) => h.horse_id)
    );
    byRider.set(m.rider_id, horses);
  }

  const masterRiderOf = (e: EntryForMembership) => (e.rider_id ? masterRider.get(e.rider_id) ?? null : null);
  const horseKey = (e: EntryForMembership) => e.horse_id ?? `entry:${e.id}`;
  const registeredHorse = (e: EntryForMembership, horses: Set<string>) => {
    const mh = e.horse_id ? masterHorse.get(e.horse_id) : null;
    return !!mh && horses.has(mh);
  };

  const freeHorse = new Map<string, string>();
  for (const e of entries) {
    const mr = masterRiderOf(e);
    const horses = mr ? byRider.get(mr) : undefined;
    if (!mr || !horses) continue;
    if (registeredHorse(e, horses)) {
      out.add(e.id);
      continue;
    }
    if (horses.size === 0 && !isExempt(e) && !freeHorse.has(mr)) freeHorse.set(mr, horseKey(e));
  }
  for (const e of entries) {
    const mr = masterRiderOf(e);
    if (mr && freeHorse.get(mr) === horseKey(e)) out.add(e.id);
  }
  return { applies: true, ids: out };
}

export async function registeredEntryIds(
  event: EventForMembership,
  entries: EntryForMembership[]
): Promise<{ rider: Set<string>; pair: Set<string> }> {
  const rider = new Set<string>();
  const pair = new Set<string>();
  if (!event.series_id || !entries.length) return { rider, pair };

  const date = event.saturday_date || event.sunday_date || new Date().toISOString().slice(0, 10);
  const { data: season } = await supabaseAdmin
    .from("circuit_seasons")
    .select("id")
    .eq("series_id", event.series_id)
    .eq("season", Number(date.slice(0, 4)))
    .maybeSingle();
  if (!season) return { rider, pair };

  const riderIds = [...new Set(entries.map((e) => e.rider_id).filter(Boolean))] as string[];
  const horseIds = [...new Set(entries.map((e) => e.horse_id).filter(Boolean))] as string[];
  if (!riderIds.length) return { rider, pair };

  const [{ data: sr }, { data: sh }] = await Promise.all([
    supabaseAdmin.from("show_riders").select("id, circuit_rider_id").in("id", riderIds),
    horseIds.length
      ? supabaseAdmin.from("show_horses").select("id, circuit_horse_id").in("id", horseIds)
      : Promise.resolve({ data: [] as { id: string; circuit_horse_id: string | null }[] }),
  ]);
  const masterRider = new Map((sr ?? []).map((r) => [r.id as string, r.circuit_rider_id as string | null]));
  const masterHorse = new Map((sh ?? []).map((h) => [h.id as string, h.circuit_horse_id as string | null]));
  const masterRiderIds = [...new Set([...masterRider.values()].filter(Boolean))] as string[];
  if (!masterRiderIds.length) return { rider, pair };

  const { data: members } = await supabaseAdmin
    .from("circuit_memberships")
    .select("rider_id, registered_on, circuit_membership_horses ( horse_id, status, added_on )")
    .eq("season_id", season.id)
    .eq("status", "active")
    .lte("registered_on", date)
    .in("rider_id", masterRiderIds);

  const byRider = new Map<string, Set<string>>();
  for (const m of (members ?? []) as MembershipRow[]) {
    byRider.set(
      m.rider_id,
      new Set((m.circuit_membership_horses ?? []).filter((h) => h.status === "active" && h.added_on <= date).map((h) => h.horse_id))
    );
  }

  for (const e of entries) {
    const mr = e.rider_id ? masterRider.get(e.rider_id) : null;
    const horses = mr ? byRider.get(mr) : undefined;
    if (!horses) continue;
    rider.add(e.id);
    const mh = e.horse_id ? masterHorse.get(e.horse_id) : null;
    if (mh && horses.has(mh)) pair.add(e.id);
  }
  return { rider, pair };
}
