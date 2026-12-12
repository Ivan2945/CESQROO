"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function toggleBinomioRiderAction(formData: FormData) {
  const { isAdmin, user } = await requireClubAdmin();
  if (!isAdmin) throw new Error("Solo administradores.");

  const seriesId = String(formData.get("series_id") || "");
  const riderId = String(formData.get("rider_id") || "");
  const eventId = String(formData.get("event_id") || "");
  const on = formData.get("on") === "1";
  if (!seriesId || !riderId) throw new Error("Datos incompletos.");

  const { error } = on
    ? await supabaseAdmin
        .from("standings_binomio_riders")
        .upsert({ series_id: seriesId, rider_id: riderId, created_by: user.id }, { onConflict: "series_id,rider_id" })
    : await supabaseAdmin.from("standings_binomio_riders").delete().eq("series_id", seriesId).eq("rider_id", riderId);
  if (error) throw new Error(error.message);

  revalidatePath(`/admin/events/${eventId}/standings`);
}
