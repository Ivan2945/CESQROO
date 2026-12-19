import { supabaseAdmin } from "@/lib/supabase/admin";
import { latestByHorse } from "@/lib/coggins/status";

export type ShowCoggins = "ok" | "grace" | "expired" | "positive" | "none";

export const SHOW_COGGINS_TEXT: Record<ShowCoggins, string> = {
  ok: "Coggins vigente",
  grace: "Coggins en periodo de gracia",
  expired: "Coggins vencido para el show",
  positive: "Coggins POSITIVO",
  none: "Sin Coggins registrado",
};

export const SHOW_COGGINS_FLAG: Record<ShowCoggins, boolean> = { ok: false, grace: false, expired: true, positive: true, none: true };

export type CogginsContext = { lastDay: string; grace: number };

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export async function eventCogginsContext(event: { series_id?: string | null; saturday_date?: string | null; sunday_date?: string | null }): Promise<CogginsContext> {
  const dates = [event.saturday_date, event.sunday_date].filter(Boolean) as string[];
  const lastDay = dates.length ? dates.sort().at(-1)! : new Date().toISOString().slice(0, 10);
  let grace = 0;
  if (event.series_id) {
    const { data } = await supabaseAdmin.from("series").select("coggins_grace_days").eq("id", event.series_id).maybeSingle();
    grace = Math.max(0, Number(data?.coggins_grace_days ?? 0) || 0);
  }
  return { lastDay, grace };
}

export async function eventCogginsContextBySlug(slug: string): Promise<CogginsContext | null> {
  const { data } = await supabaseAdmin.from("events").select("series_id, saturday_date, sunday_date").eq("slug", slug).maybeSingle();
  return data ? eventCogginsContext(data) : null;
}

export function showCogginsStatus(t: { expires_on: string; result?: string | null } | null | undefined, ctx: CogginsContext): ShowCoggins {
  if (!t) return "none";
  if ((t.result ?? "").toUpperCase().startsWith("POSITIV")) return "positive";
  if (t.expires_on >= ctx.lastDay) return "ok";
  if (addDays(t.expires_on, ctx.grace) >= ctx.lastDay) return "grace";
  return "expired";
}

export async function cogginsForShowHorses(showHorseIds: string[], ctx: CogginsContext) {
  const out = new Map<string, { status: ShowCoggins; expires: string | null }>();
  const ids = [...new Set(showHorseIds.filter(Boolean))];
  if (!ids.length) return out;

  const links = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabaseAdmin.from("show_horses").select("id, circuit_horse_id").in("id", ids.slice(i, i + 200));
    for (const r of data ?? []) links.set(r.id as string, (r.circuit_horse_id as string | null) ?? null);
  }
  const horseIds = [...new Set([...links.values()].filter(Boolean))] as string[];
  const tests: { horse_id: string; test_date: string; expires_on: string; result: string | null }[] = [];
  for (let i = 0; i < horseIds.length; i += 200) {
    const { data } = await supabaseAdmin.from("horse_tests").select("horse_id, test_date, expires_on, result").in("horse_id", horseIds.slice(i, i + 200));
    tests.push(...((data ?? []) as typeof tests));
  }
  const latest = latestByHorse(tests);
  for (const id of ids) {
    const h = links.get(id);
    const t = h ? latest.get(h) : undefined;
    out.set(id, { status: showCogginsStatus(t, ctx), expires: t?.expires_on ?? null });
  }
  return out;
}
