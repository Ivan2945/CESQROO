"use server";

import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/types/actions";


type Club = { id: string; name: string; slug: string | null };

function getText(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export async function createClubAction(
  _prev: ActionResult<Club>,
  formData: FormData
): Promise<ActionResult<Club>> {
  const { supabase, profile } = await requireClubAdmin();

  if (profile.role !== "admin") return { ok: false, message: "Sin acceso." };

  const name = getText(formData, "name");
  const slug = getText(formData, "slug") || null;
  if (!name) return { ok: false, message: "El nombre del club es obligatorio." };

  const { data, error } = await supabase
    .from("clubs")
    .insert({ name, slug })
    .select("id, name, slug")
    .single();

  if (error) return { ok: false, message: error.message };

  revalidatePath("/club/clubs");

  return { ok: true, message: "Club Creado", data };
}

export type ClubUpdateState = { ok: boolean; message: string } | null;

export async function updateClubAction(clubId: string, _prev: ClubUpdateState, formData: FormData): Promise<ClubUpdateState> {
  const { profile, clubId: ownClub } = await requireClubAdmin();
  const isAdmin = profile.role === "admin";
  if (!isAdmin && ownClub !== clubId) return { ok: false, message: "Sin acceso a este club." };

  const opt = (k: string) => getText(formData, k) || null;
  const email = opt("email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Correo inválido." };

  const patch: Record<string, string | null> = {
    short_name: opt("short_name"),
    representative: opt("representative"),
    coach: opt("coach"),
    phone: opt("phone"),
    email,
    city: opt("city"),
    state: opt("state"),
    address: opt("address"),
    notes: opt("notes"),
  };

  if (isAdmin) {
    const name = getText(formData, "name");
    if (!name) return { ok: false, message: "El nombre es obligatorio." };
    patch.name = name;
    patch.slug = opt("slug");
    const kind = getText(formData, "kind");
    if (kind === "circuito" || kind === "visitante") patch.kind = kind;
  }

  const { error } = await supabaseAdmin.from("clubs").update(patch).eq("id", clubId);
  if (error) return { ok: false, message: error.message };

  revalidatePath(`/club/clubs/${clubId}`);
  revalidatePath("/club/clubs");
  return { ok: true, message: "Cambios guardados." };
}

export async function setClubArchivedAction(clubId: string, archive: boolean): Promise<{ ok: boolean; message: string }> {
  const { isAdmin } = await requireClubAdmin();
  if (!isAdmin) return { ok: false, message: "Solo un administrador puede archivar clubes." };
  const { data, error } = await supabaseAdmin.rpc("set_club_archived", { p_club: clubId, p_archive: archive });
  if (error) return { ok: false, message: error.message };
  for (const p of ["/club", "/club/clubs", `/club/clubs/${clubId}`, "/club/horses", "/club/riders", "/club/tests", "/club/membresias"]) revalidatePath(p);
  const d = (data ?? {}) as { riders?: number; horses?: number };
  return {
    ok: true,
    message: archive
      ? `Club archivado: ${d.riders ?? 0} jinete(s) y ${d.horses ?? 0} caballo(s) archivados.`
      : `Club reactivado: ${d.riders ?? 0} jinete(s) y ${d.horses ?? 0} caballo(s) recuperaron su estatus anterior.`,
  };
}
