"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Res = { ok: true; message: string } | { ok: false; message: string };

export async function mergeRecordsAction(kind: "rider" | "horse", keepId: string, ids: string[]): Promise<Res> {
  const { isAdmin } = await requireClubAdmin();
  if (!isAdmin) return { ok: false, message: "Solo un administrador puede fusionar registros." };
  const dups = [...new Set(ids)].filter((id) => id && id !== keepId);
  if (!keepId || !dups.length) return { ok: false, message: "Seleccione al menos dos registros y cuál conservar." };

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
