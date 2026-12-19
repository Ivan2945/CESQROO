import { supabaseAdmin } from "@/lib/supabase/admin";

function cancunYear() {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Cancun", year: "numeric" }).format(new Date()));
}

export async function currentInscritos(): Promise<{ year: number | null; riders: Set<string>; horses: Set<string> }> {
  const { data: seasons } = await supabaseAdmin.from("circuit_seasons").select("id, season, registration_open").order("season", { ascending: false });
  const list = seasons ?? [];
  const now = cancunYear();
  let pick = list.filter((s) => s.season === now);
  if (!pick.length) pick = list.filter((s) => s.registration_open);
  if (!pick.length && list.length) pick = [list[0]];
  if (!pick.length) return { year: null, riders: new Set(), horses: new Set() };

  const year = Math.max(...pick.map((s) => s.season as number));
  const ids = pick.filter((s) => s.season === year).map((s) => s.id as string);

  const riders = new Set<string>();
  const horses = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin
      .from("circuit_memberships")
      .select("rider_id, circuit_membership_horses ( horse_id, status )")
      .in("season_id", ids)
      .eq("status", "active")
      .range(from, from + 999);
    for (const m of data ?? []) {
      riders.add(m.rider_id as string);
      for (const h of (m.circuit_membership_horses ?? []) as { horse_id: string; status: string }[]) if (h.status === "active") horses.add(h.horse_id);
    }
    if (!data || data.length < 1000) break;
  }
  return { year, riders, horses };
}
