"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { HORSE_STATUSES, RIDER_STATUSES } from "@/lib/recordStatus";

type Res = { ok: boolean; message: string };

export async function bulkStatusAction(kind: "rider" | "horse", ids: string[], status: string): Promise<Res> {
  const { supabase, clubId, isAdmin } = await requireClubAdmin();
  const allowed = (kind === "horse" ? HORSE_STATUSES : RIDER_STATUSES).map((s) => s.value);
  if (!allowed.includes(status)) return { ok: false, message: "Estatus no válido." };
  const unique = [...new Set(ids)].filter(Boolean);
  if (!unique.length) return { ok: false, message: "Seleccione al menos un registro." };
  if (!isAdmin && !clubId) return { ok: false, message: "Sin club asignado." };

  const table = kind === "horse" ? "horses" : "riders";
  let updated = 0;
  for (let i = 0; i < unique.length; i += 200) {
    let q = supabase.from(table).update({ status }).in("id", unique.slice(i, i + 200));
    if (!isAdmin) q = q.eq("club_id", clubId!);
    const { data, error } = await q.select("id");
    if (error) return { ok: false, message: `${updated ? `${updated} actualizado(s). ` : ""}Error: ${error.message}` };
    updated += data?.length ?? 0;
  }

  revalidatePath(kind === "horse" ? "/club/horses" : "/club/riders");
  revalidatePath("/club/tests");
  revalidatePath("/club/membresias");
  revalidatePath("/club");
  const noun = kind === "horse" ? (updated === 1 ? "caballo actualizado" : "caballos actualizados") : updated === 1 ? "jinete actualizado" : "jinetes actualizados";
  const skipped = unique.length - updated;
  return { ok: true, message: `${updated} ${noun}.${skipped ? ` ${skipped} sin permiso o no encontrados.` : ""}` };
}
