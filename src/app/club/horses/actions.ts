"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import type { ActionResult } from "@/lib/types/actions";
import { supabaseAdmin } from "@/lib/supabase/admin";


function getText(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function getIntOrNull(fd: FormData, key: string) {
  const v = getText(fd, key);
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Resolve club_id for operations that must be club-scoped.
// - club_admin: uses profile clubId
// - admin: must pass club_id in formData (hidden input), and we validate it matches the horse
async function resolveClubIdForHorse(
  supabase: any,
  profile: { role: string },
  clubId: string | null,
  horseId: string,
  formData?: FormData
) {
  if (profile.role !== "admin") {
    if (!clubId) throw new Error("No club_id available for this user.");
    return clubId;
  }

  const passed = formData ? (getText(formData, "club_id") || null) : null;
  if (!passed) throw new Error("club_id is required for admin operations.");

  const { data: horse, error } = await supabase
    .from("horses")
    .select("id, club_id")
    .eq("id", horseId)
    .single();

  if (error) throw new Error(error.message);
  if (!horse) throw new Error("Horse not found.");

  if (horse.club_id !== passed) {
    throw new Error("club_id does not match the horse's club.");
  }

  return passed;
}

export async function createHorseAction(formData: FormData) {
  const { supabase, profile, clubId } = await requireClubAdmin();

  // - admin: must provide club_id from form
  // - club_admin: use profile.club_id
  const club_id = profile.role === "admin" ? (getText(formData, "club_id") || null) : clubId;
  if (!club_id) throw new Error("club_id is required to create a horse.");

  const name = getText(formData, "name");
  const sex = getText(formData, "sex") || null;
  const birth_year = getIntOrNull(formData, "birth_year");
  const microchip = getText(formData, "microchip") || null;
  const notes = getText(formData, "notes") || null;

  if (!name) throw new Error("name is required.");

  const { error } = await supabase.from("horses").insert({
    club_id,
    name,
    sex,
    birth_year,
    microchip,
    notes,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/club/horses");
  redirect("/club/horses");
}

export async function updateHorseAction(horseId: string, formData: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const club_id = await resolveClubIdForHorse(supabase, profile, clubId, horseId, formData);

  const name = getText(formData, "name");
  const sex = getText(formData, "sex") || null;
  const birth_year = getIntOrNull(formData, "birth_year");
  const microchip = getText(formData, "microchip") || null;
  const notes = getText(formData, "notes") || null;
  const status = getText(formData, "status") || "active";
  const reg = getText(formData, "reg_number").toUpperCase();

  if (!name) throw new Error("name is required.");

  const patch: Record<string, string | number | null> = { name, sex, birth_year, microchip, notes, status };
  if (profile.role === "admin" && reg) {
    if (!/^C\d{4,}$/.test(reg)) throw new Error("El número de registro debe ser C seguido de al menos 4 dígitos (ej. C0001).");
    patch.reg_number = reg;
  }

  const { error } = await supabase
    .from("horses")
    .update(patch)
    .eq("id", horseId)
    .eq("club_id", club_id);

  if (error) throw new Error(/horses_reg_number_key/.test(error.message) ? "Ese número de registro ya está asignado a otro caballo." : error.message);

  revalidatePath(`/club/horses/${horseId}`);
  revalidatePath("/club/horses");
}

export async function linkRiderToHorseAction(horseId: string, formData: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const riderId = getText(formData, "rider_id");
  const relationship = getText(formData, "relationship") || null;
  if (!riderId) throw new Error("rider_id is required");

  // Determine club_id for the link row:
  // - club_admin: use their clubId
  // - admin: infer from the horse (and validate against passed club_id if present)
  const club_id =
    profile.role === "admin"
      ? await resolveClubIdForHorse(supabase, profile, clubId, horseId, formData)
      : clubId;

  if (!club_id) throw new Error("club_id is required.");

  const { data: horseRow } = await supabaseAdmin.from("horses").select("id, club_id").eq("id", horseId).maybeSingle();
  if (!horseRow) throw new Error("Caballo no encontrado.");
  if (profile.role !== "admin" && horseRow.club_id !== club_id) throw new Error("Sin acceso a este caballo.");

  const { data: rider } = await supabaseAdmin.from("riders").select("id").eq("id", riderId).maybeSingle();
  if (!rider) throw new Error("Jinete no encontrado.");

  const { error } = await supabaseAdmin.from("rider_horses").insert({
    club_id: horseRow.club_id,
    rider_id: riderId,
    horse_id: horseId,
    relationship,
  });

  if (error) throw new Error(/duplicate key/i.test(error.message) ? "Ese jinete ya está vinculado a este caballo." : error.message);

  revalidatePath(`/club/horses/${horseId}`);
  revalidatePath(`/club/riders/${riderId}`);
}

export async function unlinkRiderFromHorseAction(horseId: string, riderId: string, formData?: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const club_id =
    profile.role === "admin"
      ? await resolveClubIdForHorse(supabase, profile, clubId, horseId, formData)
      : clubId;

  if (!club_id) throw new Error("club_id is required.");

  const { data: horseRow } = await supabaseAdmin.from("horses").select("id, club_id").eq("id", horseId).maybeSingle();
  if (!horseRow) throw new Error("Caballo no encontrado.");
  if (profile.role !== "admin" && horseRow.club_id !== club_id) throw new Error("Sin acceso a este caballo.");

  const { error } = await supabaseAdmin
    .from("rider_horses")
    .delete()
    .eq("horse_id", horseId)
    .eq("rider_id", riderId);

  if (error) throw new Error(error.message);

  revalidatePath(`/club/horses/${horseId}`);
  revalidatePath(`/club/riders/${riderId}`);
}

export async function createHorseActionState(
  _prev: ActionResult<void>,
  formData: FormData
): Promise<ActionResult<void>> {
  try {
    await createHorseAction(formData);
    return { ok: true, data: undefined, message: "Created" };
  } catch (e: any) {
    return { ok: false, message: e?.message ?? "Failed to create horse" };
  }
}
export type HorseMovePreview = { linksKept: number; linksDropped: number; tests: number; memberships: number };

export async function moveHorseClubAction(horseId: string, targetClubId: string, dryRun: boolean): Promise<ActionResult<HorseMovePreview>> {
  try {
    const { isAdmin } = await requireClubAdmin();
    if (!isAdmin) return { ok: false, message: "Solo un administrador puede cambiar el club de un caballo." };
    if (!targetClubId) return { ok: false, message: "Seleccione un club destino." };

    const { data: horse } = await supabaseAdmin.from("horses").select("id, club_id").eq("id", horseId).maybeSingle();
    if (!horse) return { ok: false, message: "Caballo no encontrado." };
    if (horse.club_id === targetClubId) return { ok: false, message: "El caballo ya pertenece a ese club." };
    const { data: target } = await supabaseAdmin.from("clubs").select("id").eq("id", targetClubId).maybeSingle();
    if (!target) return { ok: false, message: "Club destino no encontrado." };

    const [{ data: links }, { count: tests }, { count: memberships }] = await Promise.all([
      supabaseAdmin.from("rider_horses").select("rider_id, relationship").eq("horse_id", horseId),
      supabaseAdmin.from("horse_tests").select("id", { count: "exact", head: true }).eq("horse_id", horseId),
      supabaseAdmin.from("circuit_membership_horses").select("id", { count: "exact", head: true }).eq("horse_id", horseId).eq("status", "active"),
    ]);

    const rows = (links ?? []) as unknown as { rider_id: string; relationship: string | null }[];
    const byRider = new Map<string, (typeof rows)[number]>();
    for (const r of rows) if (!byRider.has(r.rider_id) || (!byRider.get(r.rider_id)!.relationship && r.relationship)) byRider.set(r.rider_id, r);
    const keep = [...byRider.values()];
    const preview: HorseMovePreview = {
      linksKept: keep.length,
      linksDropped: 0,
      tests: tests ?? 0,
      memberships: memberships ?? 0,
    };
    if (dryRun) return { ok: true, data: preview };

    const { error: delErr } = await supabaseAdmin.from("rider_horses").delete().eq("horse_id", horseId);
    if (delErr) return { ok: false, message: delErr.message };
    const { error: upErr } = await supabaseAdmin.from("horses").update({ club_id: targetClubId }).eq("id", horseId);
    if (upErr) return { ok: false, message: upErr.message };
    if (keep.length) {
      const { error: insErr } = await supabaseAdmin
        .from("rider_horses")
        .insert(keep.map((k) => ({ club_id: targetClubId, rider_id: k.rider_id, horse_id: horseId, relationship: k.relationship })));
      if (insErr) return { ok: false, message: `Caballo movido, pero no se pudieron conservar los jinetes: ${insErr.message}` };
    }
    await supabaseAdmin.from("horse_tests").update({ club_id: targetClubId }).eq("horse_id", horseId);
    await supabaseAdmin.from("horse_tests_archive").update({ club_id: targetClubId }).eq("horse_id", horseId);

    revalidatePath(`/club/horses/${horseId}`);
    revalidatePath("/club/horses");
    revalidatePath("/club/tests");
    return { ok: true, data: preview, message: "Caballo movido." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error al mover el caballo." };
  }
}
