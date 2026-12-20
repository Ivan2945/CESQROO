"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Res = { ok: true; message: string } | { ok: false; message: string };

export async function mergeRecordsAction(kind: "rider" | "horse", keepId: string, ids: string[]): Promise<Res> {
  const { isAdmin, clubId } = await requireClubAdmin();
  const dups = [...new Set(ids)].filter((id) => id && id !== keepId);
  if (!keepId || !dups.length) return { ok: false, message: "Seleccione al menos dos registros y cuál conservar." };

  if (!isAdmin) {
    if (!clubId) return { ok: false, message: "Sin club asignado." };
    const { data: rows, error } = await supabaseAdmin
      .from(kind === "horse" ? "horses" : "riders")
      .select("id, club_id")
      .in("id", [keepId, ...dups]);
    if (error) return { ok: false, message: error.message };
    if ((rows ?? []).length !== dups.length + 1 || (rows ?? []).some((r) => r.club_id !== clubId))
      return { ok: false, message: "Solo puede fusionar registros de su propio club." };
  }

  const fn = kind === "horse" ? "merge_club_horses" : "merge_club_riders";
  let merged = 0;
  for (const dup of dups) {
    const { error } = await supabaseAdmin.rpc(fn, { p_keep: keepId, p_dup: dup });
    if (error) {
      revalidatePath(kind === "horse" ? "/club/horses" : "/club/riders");
      return { ok: false, message: `${merged ? `${merged} fusionado(s). ` : ""}Error: ${error.message}` };
    }
    merged += 1;
  }

  revalidatePath(kind === "horse" ? "/club/horses" : "/club/riders");
  revalidatePath("/club/tests");
  revalidatePath("/club/membresias");
  return { ok: true, message: `${merged} registro(s) fusionado(s).` };
}
