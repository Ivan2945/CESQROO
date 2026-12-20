"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Res = { ok: boolean; message: string };

export async function undoGroupAction(txs: number[]): Promise<Res> {
  try {
    const { clubId, isAdmin } = await requireClubAdmin();
    const list = [...new Set(txs)].filter((t) => Number.isFinite(t)).sort((a, b) => b - a);
    if (!list.length) return { ok: false, message: "Nada que deshacer." };

    const { data: entries, error } = await supabaseAdmin.from("change_log").select("tx, club_ids, undone_at, created_at").in("tx", list);
    if (error) return { ok: false, message: error.message };
    if (!entries?.length) return { ok: false, message: "Operación no encontrada." };
    if (entries.some((e) => e.undone_at)) return { ok: false, message: "Esta operación ya fue deshecha." };
    const limit = Date.now() - 7 * 24 * 60 * 60 * 1000;
    if (entries.some((e) => new Date(e.created_at as string).getTime() < limit)) return { ok: false, message: "Solo se pueden deshacer cambios de los últimos 7 días." };
    if (!isAdmin && entries.some((e) => !((e.club_ids as string[]) ?? []).includes(clubId ?? "")))
      return { ok: false, message: "Esta operación incluye cambios de otro club. Pida a un administrador que la deshaga." };

    let done = 0;
    for (const tx of list) {
      const { error: uErr } = await supabaseAdmin.rpc("undo_change_tx", { p_tx: tx });
      if (uErr) return { ok: false, message: `${done ? "Deshecho en parte. " : ""}${uErr.message}` };
      done += 1;
    }

    for (const p of ["/club", "/club/horses", "/club/riders", "/club/tests", "/club/membresias", "/club/historial", "/club/clubs"]) revalidatePath(p);
    return { ok: true, message: "Cambios deshechos." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}
