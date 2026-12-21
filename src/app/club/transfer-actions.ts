"use server";

import { revalidatePath } from "next/cache";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { moveHorse, moveRider } from "@/lib/clubMoves";

type Res = { ok: boolean; message: string };

function refresh(kind: "horse" | "rider", recordId: string) {
  revalidatePath("/club");
  revalidatePath(kind === "horse" ? `/club/horses/${recordId}` : `/club/riders/${recordId}`);
}

export async function requestTransferAction(kind: "horse" | "rider", recordId: string, toClubId: string, moveHorses: boolean): Promise<Res> {
  try {
    const { user, clubId, isAdmin } = await requireClubAdmin();
    if (!toClubId) return { ok: false, message: "Seleccione un club destino." };
    const table = kind === "horse" ? "horses" : "riders";
    const { data: rec } = await supabaseAdmin.from(table).select("*").eq("id", recordId).maybeSingle();
    if (!rec) return { ok: false, message: "Registro no encontrado." };
    if (!isAdmin && rec.club_id !== clubId) return { ok: false, message: "Solo puede enviar registros de su propio club." };
    if (rec.club_id === toClubId) return { ok: false, message: "Ya pertenece a ese club." };
    const { data: target } = await supabaseAdmin.from("clubs").select("id, archived_at").eq("id", toClubId).maybeSingle();
    if (!target) return { ok: false, message: "Club destino no encontrado." };
    if (target.archived_at) return { ok: false, message: "El club destino está archivado." };

    const name =
      kind === "horse"
        ? String(rec.name ?? "")
        : String(rec.full_name || [rec.first_name, rec.last_name].filter(Boolean).join(" ") || "");

    const { error } = await supabaseAdmin.from("club_transfers").insert({
      kind,
      record_id: recordId,
      record_name: name,
      from_club_id: rec.club_id,
      to_club_id: toClubId,
      move_horses: kind === "rider" ? moveHorses : false,
      requested_by: user.id,
    });
    if (error) return { ok: false, message: /club_transfers_one_pending/.test(error.message) ? "Ya hay una transferencia pendiente para este registro." : error.message };
    refresh(kind, recordId);
    return { ok: true, message: "Solicitud enviada. El club destino debe aceptarla." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

async function loadPending(id: string) {
  const { data } = await supabaseAdmin.from("club_transfers").select("*").eq("id", id).maybeSingle();
  if (!data) throw new Error("Transferencia no encontrada.");
  if (data.status !== "pending") throw new Error("Esta transferencia ya fue resuelta.");
  return data as {
    id: string;
    kind: "horse" | "rider";
    record_id: string;
    from_club_id: string;
    to_club_id: string;
    move_horses: boolean;
  };
}

export async function decideTransferAction(id: string, accept: boolean): Promise<Res> {
  try {
    const { user, clubId, isAdmin } = await requireClubAdmin();
    const t = await loadPending(id);
    if (!isAdmin && t.to_club_id !== clubId) return { ok: false, message: "Solo el club destino puede aceptar o rechazar." };

    if (accept) {
      const table = t.kind === "horse" ? "horses" : "riders";
      const { data: rec } = await supabaseAdmin.from(table).select("club_id").eq("id", t.record_id).maybeSingle();
      if (!rec) return { ok: false, message: "El registro ya no existe." };
      if (rec.club_id !== t.from_club_id) return { ok: false, message: "El registro ya cambió de club; la solicitud ya no es válida." };
      if (t.kind === "horse") await moveHorse(t.record_id, t.to_club_id, false);
      else await moveRider(t.record_id, t.to_club_id, t.move_horses, false);
    }

    const { error } = await supabaseAdmin
      .from("club_transfers")
      .update({ status: accept ? "accepted" : "rejected", decided_by: user.id, decided_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return { ok: false, message: error.message };
    refresh(t.kind, t.record_id);
    return { ok: true, message: accept ? "Transferencia aceptada." : "Transferencia rechazada." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function cancelTransferAction(id: string): Promise<Res> {
  try {
    const { user, clubId, isAdmin } = await requireClubAdmin();
    const t = await loadPending(id);
    if (!isAdmin && t.from_club_id !== clubId) return { ok: false, message: "Solo el club que envía puede cancelar." };
    const { error } = await supabaseAdmin
      .from("club_transfers")
      .update({ status: "cancelled", decided_by: user.id, decided_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return { ok: false, message: error.message };
    refresh(t.kind, t.record_id);
    return { ok: true, message: "Solicitud cancelada." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}
