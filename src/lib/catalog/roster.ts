import { supabaseAdmin } from "@/lib/supabase/admin";
import { byName, riderName } from "@/lib/names";
import { COGGINS_TEXT, addDaysISO, cogginsStatus, latestByHorse, todayISO } from "@/lib/coggins/status";
import { currentInscritos } from "@/lib/memberships/inscritos";
import { SHOW_COGGINS_FLAG, SHOW_COGGINS_TEXT, showCogginsStatus, type CogginsContext, type ShowCoggins } from "@/lib/coggins/eventCheck";

export type RosterRiderOut = { id: string; first_name: string; last_name: string; full_name: string | null; hint?: string };
export type RosterHorseOut = { id: string; name: string; hint?: string; warn?: boolean; coggins?: ShowCoggins; cogginsExpires?: string | null };

async function all<T>(table: string, cols: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from(table).select(cols).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function showRoster(ctx?: CogginsContext | null): Promise<{ riders: RosterRiderOut[]; horses: RosterHorseOut[] }> {
  const [showRiders, showHorses, riders, horses, tests, inscritos] = await Promise.all([
    all<{ id: string; first_name: string; last_name: string; full_name: string | null; circuit_rider_id: string | null }>(
      "show_riders",
      "id, first_name, last_name, full_name, circuit_rider_id"
    ),
    all<{ id: string; name: string; circuit_horse_id: string | null }>("show_horses", "id, name, circuit_horse_id"),
    all<{ id: string; reg_number: string | null; status: string | null }>("riders", "id, reg_number, status"),
    all<{ id: string; reg_number: string | null; status: string | null }>("horses", "id, reg_number, status"),
    all<{ horse_id: string; test_date: string; expires_on: string; result: string | null }>("horse_tests", "horse_id, test_date, expires_on, result"),
    currentInscritos(),
  ]);

  const riderById = new Map(riders.map((r) => [r.id, r]));
  const horseById = new Map(horses.map((h) => [h.id, h]));
  const latest = latestByHorse(tests);
  const today = todayISO();
  const in30 = addDaysISO(30);
  const tag = inscritos.year ? `Inscrito ${inscritos.year}` : "Inscrito";

  const outRiders: RosterRiderOut[] = [];
  for (const s of showRiders) {
    const c = s.circuit_rider_id ? riderById.get(s.circuit_rider_id) : undefined;
    if (c && c.status && c.status !== "active") continue;
    const hint = c ? [c.reg_number, inscritos.riders.has(c.id) ? tag : null].filter(Boolean).join(" · ") : "";
    outRiders.push({ id: s.id, first_name: s.first_name, last_name: s.last_name, full_name: s.full_name, hint: hint || undefined });
  }

  const outHorses: RosterHorseOut[] = [];
  for (const s of showHorses) {
    const c = s.circuit_horse_id ? horseById.get(s.circuit_horse_id) : undefined;
    if (c && c.status && c.status !== "active") continue;
    let hint = "";
    let warn = false;
    let coggins: ShowCoggins | undefined;
    const t = c ? latest.get(c.id) : undefined;
    if (ctx) {
      coggins = showCogginsStatus(t, ctx);
      warn = SHOW_COGGINS_FLAG[coggins];
      hint = [c?.reg_number, c && inscritos.horses.has(c.id) ? tag : null, SHOW_COGGINS_TEXT[coggins]].filter(Boolean).join(" · ");
    } else if (c) {
      const st = cogginsStatus(t, today, in30);
      warn = st === "expired" || st === "positive" || st === "none";
      hint = [c.reg_number, inscritos.horses.has(c.id) ? tag : null, COGGINS_TEXT[st]].filter(Boolean).join(" · ");
    }
    outHorses.push({ id: s.id, name: s.name, hint: hint || undefined, warn: warn || undefined, coggins, cogginsExpires: t?.expires_on ?? null });
  }

  return { riders: outRiders.sort(byName(riderName)), horses: outHorses.sort(byName((h: RosterHorseOut) => h.name)) };
}
