// cesqroo-portal/src/app/club/riders/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseServer } from "@/lib/supabaseServer";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/types/actions";

// Move a rider to another club (admin only). Calls the DB function
// move_rider_to_club(rider, target_club, move_horses, dry_run).
export async function moveRiderClubAction(
  riderId: string,
  targetClubId: string,
  moveHorses: boolean,
  dryRun: boolean
): Promise<ActionResult<Record<string, unknown>>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "No autenticado." };
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) return { ok: false, message: "Solo un administrador puede cambiar el club de un jinete." };
  if (!targetClubId) return { ok: false, message: "Seleccione un club destino." };

  const { data: before } = await supabaseAdmin.from("rider_horses").select("horse_id, relationship").eq("rider_id", riderId);

  const { data, error } = await supabaseAdmin.rpc("move_rider_to_club", {
    p_rider: riderId,
    p_target_club: targetClubId,
    p_move_horses: moveHorses,
    p_dry_run: dryRun,
  });
  if (error) return { ok: false, message: error.message };

  if (!dryRun) {
    const pairs = new Map<string, string | null>();
    for (const l of before ?? []) if (!pairs.has(l.horse_id) || (!pairs.get(l.horse_id) && l.relationship)) pairs.set(l.horse_id, l.relationship);
    if (pairs.size) {
      const { data: horses } = await supabaseAdmin.from("horses").select("id, club_id").in("id", [...pairs.keys()]);
      await supabaseAdmin.from("rider_horses").delete().eq("rider_id", riderId);
      const rows = (horses ?? []).map((h) => ({ club_id: h.club_id, rider_id: riderId, horse_id: h.id, relationship: pairs.get(h.id) ?? null }));
      if (rows.length) {
        const { error: insErr } = await supabaseAdmin.from("rider_horses").insert(rows);
        if (insErr) return { ok: false, message: `Jinete movido, pero no se pudieron conservar sus caballos: ${insErr.message}` };
      }
    }
    revalidatePath(`/club/riders/${riderId}`);
    revalidatePath("/club/riders");
    for (const id of pairs.keys()) revalidatePath(`/club/horses/${id}`);
  }
  return { ok: true, data: (data ?? {}) as Record<string, unknown>, message: dryRun ? "preview" : "ok" };
}

function getText(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

// Resolve club_id for operations that must be club-scoped.
// - club_admin: uses profile clubId
// - admin: must pass club_id in formData (hidden input), and we validate it matches the rider
async function resolveClubIdForRider(
  supabase: any,
  profile: { role: string },
  clubId: string | null,
  riderId: string,
  formData?: FormData
) {
  if (profile.role !== "admin") {
    if (!clubId) throw new Error("No club_id available for this user.");
    return clubId;
  }

  const passed = formData ? (getText(formData, "club_id") || null) : null;
  if (!passed) throw new Error("club_id is required for admin operations.");

  const { data: rider, error } = await supabase
    .from("riders")
    .select("id, club_id")
    .eq("id", riderId)
    .single();

  if (error) throw new Error(error.message);
  if (!rider) throw new Error("Rider not found.");

  if (rider.club_id !== passed) {
    throw new Error("club_id does not match the rider's club.");
  }

  return passed;
}

export async function createRiderAction(formData: FormData) {
  const { supabase, profile, clubId } = await requireClubAdmin();
  if (profile.role !== "admin" && profile.role !== "club_admin") redirect("/");

  // - admin: must provide club_id from form
  // - club_admin: uses profile clubId
  const club_id =
    profile.role === "admin" ? (getText(formData, "club_id") || null) : clubId;

  if (!club_id) throw new Error("club_id is required to create a rider.");

  const first_name = getText(formData, "first_name");
  const last_name = getText(formData, "last_name");
  const email = getText(formData, "email") || null;
  const phone = getText(formData, "phone") || null;
  if (!first_name || !last_name) {
    throw new Error("first_name and last_name are required.");
  }

  const { error } = await supabase.from("riders").insert({
    club_id,
    first_name,
    last_name,
    full_name: `${first_name} ${last_name}`,
    email,
    phone,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/club/riders");
  redirect("/club/riders");
}

export async function updateRiderAction(riderId: string, formData: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const club_id = await resolveClubIdForRider(supabase, profile, clubId, riderId, formData);

  const first_name = getText(formData, "first_name");
  const last_name = getText(formData, "last_name");
  const email = getText(formData, "email") || null;
  const phone = getText(formData, "phone") || null;
  const status = getText(formData, "status") || "active";
  const reg = getText(formData, "reg_number").toUpperCase();
  const patch: Record<string, string | null> = { first_name, last_name, full_name: `${first_name} ${last_name}`, email, phone, status };
  if (profile.role === "admin" && reg) {
    if (!/^J\d{4,}$/.test(reg)) throw new Error("El número de registro debe ser J seguido de al menos 4 dígitos (ej. J0001).");
    patch.reg_number = reg;
  }

  if (!first_name || !last_name) {
    throw new Error("first_name and last_name are required.");
  }

  const { error } = await supabase
    .from("riders")
    .update(patch)
    .eq("id", riderId)
    .eq("club_id", club_id);

  if (error) throw new Error(/riders_reg_number_key/.test(error.message) ? "Ese número de registro ya está asignado a otro jinete." : error.message);

  revalidatePath(`/club/riders/${riderId}`);
  revalidatePath("/club/riders");
}

export async function linkHorseToRiderAction(riderId: string, formData: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const horseId = getText(formData, "horse_id");
  const relationship = getText(formData, "relationship") || null;
  if (!horseId) throw new Error("horse_id is required");

  const club_id = await resolveClubIdForRider(supabase, profile, clubId, riderId, formData);

  const { data: riderRow } = await supabaseAdmin.from("riders").select("id, club_id").eq("id", riderId).maybeSingle();
  if (!riderRow) throw new Error("Jinete no encontrado.");
  if (profile.role !== "admin" && riderRow.club_id !== club_id) throw new Error("Sin acceso a este jinete.");

  const { data: horse } = await supabaseAdmin.from("horses").select("id, club_id").eq("id", horseId).maybeSingle();
  if (!horse) throw new Error("Caballo no encontrado.");

  const { error } = await supabaseAdmin.from("rider_horses").insert({
    club_id: horse.club_id,
    rider_id: riderId,
    horse_id: horseId,
    relationship,
  });

  if (error) throw new Error(/duplicate key/i.test(error.message) ? "Ese caballo ya está vinculado a este jinete." : error.message);

  revalidatePath(`/club/riders/${riderId}`);
  revalidatePath(`/club/horses/${horseId}`);
}

export async function unlinkHorseFromRiderAction(riderId: string, horseId: string, formData?: FormData) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  const club_id = await resolveClubIdForRider(supabase, profile, clubId, riderId, formData);

  const { data: riderRow } = await supabaseAdmin.from("riders").select("id, club_id").eq("id", riderId).maybeSingle();
  if (!riderRow) throw new Error("Jinete no encontrado.");
  if (profile.role !== "admin" && riderRow.club_id !== club_id) throw new Error("Sin acceso a este jinete.");

  const { error } = await supabaseAdmin
    .from("rider_horses")
    .delete()
    .eq("rider_id", riderId)
    .eq("horse_id", horseId);

  if (error) throw new Error(error.message);

  revalidatePath(`/club/riders/${riderId}`);
  revalidatePath(`/club/horses/${horseId}`);
}

// AdminQuickCreate wrapper (useActionState signature)

export async function createRiderActionState(
  _prev: ActionResult<void>,
  formData: FormData
): Promise<ActionResult<void>> {
  try {
    await createRiderAction(formData); // your existing "real" action
    return { ok: true, data: undefined, message: "Created" };
  } catch (e: any) {
    return { ok: false, message: e?.message ?? "Failed to create rider" };
  }
}
