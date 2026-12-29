"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function switchToBinomioAction(formData: FormData) {
  const { isAdmin, user } = await requireClubAdmin();
  if (!isAdmin) throw new Error("Solo administradores.");

  const seriesId = String(formData.get("series_id") || "");
  const riderId = String(formData.get("rider_id") || "");
  const eventId = String(formData.get("event_id") || "");
  if (!seriesId || !riderId) throw new Error("Datos incompletos.");

  const { data: existing } = await supabaseAdmin
    .from("standings_binomio_riders")
    .select("created_at")
    .eq("series_id", seriesId)
    .eq("rider_id", riderId)
    .maybeSingle();
  const now = new Date();
  if (existing && new Date(existing.created_at as string).getFullYear() === now.getFullYear()) return;

  const { error } = await supabaseAdmin
    .from("standings_binomio_riders")
    .upsert({ series_id: seriesId, rider_id: riderId, created_by: user.id, created_at: now.toISOString() }, { onConflict: "series_id,rider_id" });
  if (error) throw new Error(error.message);

  if (eventId) revalidatePath(`/admin/events/${eventId}/standings`);
  revalidatePath(`/admin/circuitos/${seriesId}/temporada`);
}
