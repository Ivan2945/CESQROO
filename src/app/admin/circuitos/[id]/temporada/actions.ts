"use server";

import { revalidatePath, updateTag } from "next/cache";
import { isAdminApi } from "@/lib/auth/isAdminApi";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/types/actions";
import { PUBLIC_SEASON_TAG } from "@/lib/season/public";
import { FIRST_PUBLIC_YEAR } from "@/lib/season/calendar";
import type { SeasonCalendar, SeasonSettings } from "@/lib/season/calendar";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function saveSeasonSettingsAction(seriesId: string, year: number, input: SeasonSettings): Promise<ActionResult<void>> {
  if (!(await isAdminApi())) return { ok: false, message: "Solo administradores." };
  if (!Number.isInteger(year) || year < 2000) return { ok: false, message: "Temporada inválida." };
  if (!ISO.test(input.starts_on) || !ISO.test(input.ends_on) || input.starts_on > input.ends_on)
    return { ok: false, message: "Revise las fechas de inicio y fin." };
  if (!input.starts_on.startsWith(`${year}-`) || !input.ends_on.startsWith(`${year}-`))
    return { ok: false, message: `La temporada debe quedar dentro de ${year}, igual que las membresías.` };
  if (!Number.isInteger(input.shows) || (input.shows ?? 0) < 2) return { ok: false, message: "Indique cuántos concursos tiene la temporada (mínimo 2, con la final)." };
  if (!(input.min_pct > 0 && input.min_pct <= 100)) return { ok: false, message: "El porcentaje debe estar entre 1 y 100." };

  const { data: series, error: readError } = await supabaseAdmin.from("series").select("season_calendar").eq("id", seriesId).maybeSingle();
  if (readError) return { ok: false, message: "Falta ejecutar season_calendar.sql en Supabase." };
  if (!series) return { ok: false, message: "Circuito no encontrado." };

  if (input.final_event_id) {
    const { data: final } = await supabaseAdmin.from("events").select("series_id").eq("id", input.final_event_id).maybeSingle();
    if (final?.series_id !== seriesId) return { ok: false, message: "La final debe ser un evento de este circuito." };
  }

  const calendar: SeasonCalendar = {
    ...((series.season_calendar as SeasonCalendar | null) ?? {}),
    [String(year)]: {
      starts_on: input.starts_on,
      ends_on: input.ends_on,
      shows: input.shows,
      final_event_id: input.final_event_id || null,
      min_pct: input.min_pct,
      published: year >= FIRST_PUBLIC_YEAR && input.published === true,
    },
  };
  const { error } = await supabaseAdmin.from("series").update({ season_calendar: calendar }).eq("id", seriesId);
  if (error) return { ok: false, message: error.message };
  updateTag(PUBLIC_SEASON_TAG);
  revalidatePath(`/admin/circuitos/${seriesId}/temporada`);
  return { ok: true, data: undefined, message: "Temporada guardada." };
}
