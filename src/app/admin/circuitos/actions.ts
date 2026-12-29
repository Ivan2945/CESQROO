"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdminApi } from "@/lib/auth/isAdminApi";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeConfig, TEMPLATE_CONFIG, type EventConfig } from "@/lib/events/config";
import { slugPart } from "@/lib/events/slug";
import type { ActionResult } from "@/lib/types/actions";
import type { ScopeRule, SeriesStandingsConfig } from "@/lib/events/standingsData";

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function saveSeriesDefaultsAction(seriesId: string, raw: EventConfig): Promise<ActionResult<void>> {
  if (!(await isAdminApi())) return { ok: false, message: "Solo administradores." };
  const config = normalizeConfig(raw);
  if (config.heights.length === 0) return { ok: false, message: "Agregue al menos una altura." };
  if (config.sections.length === 0) return { ok: false, message: "Agregue al menos una sección." };
  if (config.days.length === 0) return { ok: false, message: "Agregue al menos un día." };
  const { error } = await supabaseAdmin.from("series").update({ default_config: config }).eq("id", seriesId);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/admin/circuitos/${seriesId}`);
  return { ok: true, data: undefined, message: "Valores del circuito guardados." };
}

export async function createSeriesAction(formData: FormData) {
  if (!(await isAdminApi())) redirect("/admin/events");
  const name = text(formData, "name");
  const regionId = text(formData, "region_id");
  if (!name || !regionId) throw new Error("Nombre y región son obligatorios.");
  const slug = slugPart(text(formData, "slug") || name).replace(/-/g, "");
  const subdomain = slugPart(text(formData, "subdomain") || slug);
  const { data, error } = await supabaseAdmin
    .from("series")
    .insert({ name, slug, subdomain, region_id: regionId, default_config: TEMPLATE_CONFIG })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "No se pudo crear el circuito.");
  revalidatePath("/admin/circuitos");
  redirect(`/admin/circuitos/${data.id}`);
}

export async function updateSeriesAction(formData: FormData) {
  if (!(await isAdminApi())) redirect("/admin/events");
  const id = text(formData, "id");
  const name = text(formData, "name");
  const slug = slugPart(text(formData, "slug")).replace(/-/g, "");
  const subdomain = slugPart(text(formData, "subdomain"));
  const regionId = text(formData, "region_id");
  if (!id || !name || !slug || !subdomain || !regionId) throw new Error("Completa todos los campos.");
  const { error } = await supabaseAdmin
    .from("series")
    .update({
      name,
      slug,
      subdomain,
      region_id: regionId,
      is_active: formData.get("is_active") === "on",
      coggins_grace_days: Math.max(0, Math.min(365, parseInt(text(formData, "coggins_grace_days") || "0", 10) || 0)),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin/circuitos");
  revalidatePath(`/admin/circuitos/${id}`);
}

export async function deleteSeriesAction(seriesId: string): Promise<ActionResult<void>> {
  if (!(await isAdminApi())) return { ok: false, message: "Solo administradores." };

  const { data: seasons } = await supabaseAdmin.from("circuit_seasons").select("id").eq("series_id", seriesId);
  const seasonIds = (seasons ?? []).map((s) => s.id as string);
  if (seasonIds.length) {
    const { count } = await supabaseAdmin
      .from("circuit_memberships")
      .select("id", { count: "exact", head: true })
      .in("season_id", seasonIds);
    if ((count ?? 0) > 0) {
      return { ok: false, message: `No se puede eliminar: tiene ${count} membresía(s) registradas.` };
    }
    const { count: paid } = await supabaseAdmin
      .from("payments")
      .select("id", { count: "exact", head: true })
      .in("season_id", seasonIds);
    if ((paid ?? 0) > 0) return { ok: false, message: `No se puede eliminar: tiene ${paid} pago(s) de membresía.` };
  }

  await supabaseAdmin.from("events").update({ series_id: null }).eq("series_id", seriesId);
  if (seasonIds.length) await supabaseAdmin.from("circuit_seasons").delete().in("id", seasonIds);
  const { error } = await supabaseAdmin.from("series").delete().eq("id", seriesId);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/admin/circuitos");
  revalidatePath("/admin/events");
  return { ok: true, data: undefined, message: "Circuito eliminado." };
}

export async function applyCircuitDefaultsAction(eventId: string): Promise<ActionResult<void>> {
  if (!(await isAdminApi())) return { ok: false, message: "Solo administradores." };
  const { data: ev } = await supabaseAdmin.from("events").select("series_id").eq("id", eventId).maybeSingle();
  if (!ev?.series_id) return { ok: false, message: "El evento no tiene circuito." };
  const { data: ser } = await supabaseAdmin.from("series").select("default_config").eq("id", ev.series_id).maybeSingle();
  if (!ser?.default_config) return { ok: false, message: "El circuito no tiene valores por defecto guardados." };
  const { error } = await supabaseAdmin
    .from("events")
    .update({ config: normalizeConfig(ser.default_config) })
    .eq("id", eventId);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/admin/events/${eventId}/config`);
  return { ok: true, data: undefined, message: "Valores del circuito aplicados." };
}

export async function saveSeriesPointsAction(
  seriesId: string,
  scopes: { mini_series: ScopeRule; season: ScopeRule }
): Promise<ActionResult<void>> {
  if (!(await isAdminApi())) return { ok: false, message: "Solo administradores." };
  const { data: ser } = await supabaseAdmin.from("series").select("standings_config").eq("id", seriesId).maybeSingle();
  if (!ser) return { ok: false, message: "Circuito no encontrado." };
  const prev = (ser.standings_config ?? {}) as SeriesStandingsConfig;
  const clean = (r: ScopeRule): ScopeRule => ({
    enabled: !!r.enabled,
    eligibility: r.eligibility === "zero" || r.eligibility === "exclude" ? r.eligibility : "all",
    per_day_cap: r.per_day_cap === "none" ? "none" : "first_class",
    entity_by_height: Object.fromEntries(
      Object.entries(r.entity_by_height ?? {}).filter(([h, v]) => v === "rider" || v === "choice" || (h === "Cruces" && v === "binomio"))
    ),
  });
  const next: SeriesStandingsConfig = {
    ...(prev.sections ? { sections: prev.sections } : {}),
    ...(prev.section_fallback ? { section_fallback: prev.section_fallback } : {}),
    scopes: { mini_series: clean(scopes.mini_series), season: clean(scopes.season) },
  };
  const { error } = await supabaseAdmin.from("series").update({ standings_config: next }).eq("id", seriesId);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/admin/circuitos/${seriesId}`);
  return { ok: true, data: undefined, message: "Puntos guardados." };
}
