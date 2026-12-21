import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type HorseMovePreview = { linksKept: number; linksDropped: number; tests: number; memberships: number };

export async function moveHorse(horseId: string, targetClubId: string, dryRun: boolean): Promise<HorseMovePreview> {
  const { data: horse } = await supabaseAdmin.from("horses").select("id, club_id").eq("id", horseId).maybeSingle();
  if (!horse) throw new Error("Caballo no encontrado.");
  if (horse.club_id === targetClubId) throw new Error("El caballo ya pertenece a ese club.");
  const { data: target } = await supabaseAdmin.from("clubs").select("id, archived_at").eq("id", targetClubId).maybeSingle();
  if (!target) throw new Error("Club destino no encontrado.");
  if (target.archived_at) throw new Error("El club destino está archivado.");

  const [{ data: links }, { count: tests }, { count: memberships }] = await Promise.all([
    supabaseAdmin.from("rider_horses").select("rider_id, relationship").eq("horse_id", horseId),
    supabaseAdmin.from("horse_tests").select("id", { count: "exact", head: true }).eq("horse_id", horseId),
    supabaseAdmin.from("circuit_membership_horses").select("id", { count: "exact", head: true }).eq("horse_id", horseId).eq("status", "active"),
  ]);

  const byRider = new Map<string, { rider_id: string; relationship: string | null }>();
  for (const r of (links ?? []) as { rider_id: string; relationship: string | null }[])
    if (!byRider.has(r.rider_id) || (!byRider.get(r.rider_id)!.relationship && r.relationship)) byRider.set(r.rider_id, r);
  const keep = [...byRider.values()];
  const preview: HorseMovePreview = { linksKept: keep.length, linksDropped: 0, tests: tests ?? 0, memberships: memberships ?? 0 };
  if (dryRun) return preview;

  const { error: delErr } = await supabaseAdmin.from("rider_horses").delete().eq("horse_id", horseId);
  if (delErr) throw new Error(delErr.message);
  const { error: upErr } = await supabaseAdmin.from("horses").update({ club_id: targetClubId }).eq("id", horseId);
  if (upErr) throw new Error(upErr.message);
  if (keep.length) {
    const { error: insErr } = await supabaseAdmin
      .from("rider_horses")
      .insert(keep.map((k) => ({ club_id: targetClubId, rider_id: k.rider_id, horse_id: horseId, relationship: k.relationship })));
    if (insErr) throw new Error(`Caballo movido, pero no se pudieron conservar los jinetes: ${insErr.message}`);
  }
  await supabaseAdmin.from("horse_tests").update({ club_id: targetClubId }).eq("horse_id", horseId);
  await supabaseAdmin.from("horse_tests_archive").update({ club_id: targetClubId }).eq("horse_id", horseId);

  revalidatePath(`/club/horses/${horseId}`);
  revalidatePath("/club/horses");
  revalidatePath("/club/tests");
  revalidatePath("/club");
  return preview;
}

export async function moveRider(riderId: string, targetClubId: string, moveHorses: boolean, dryRun: boolean): Promise<Record<string, unknown>> {
  const { data: before } = await supabaseAdmin.from("rider_horses").select("horse_id, relationship").eq("rider_id", riderId);

  const { data, error } = await supabaseAdmin.rpc("move_rider_to_club", {
    p_rider: riderId,
    p_target_club: targetClubId,
    p_move_horses: moveHorses,
    p_dry_run: dryRun,
  });
  if (error) throw new Error(error.message);
  if (dryRun) return (data ?? {}) as Record<string, unknown>;

  const pairs = new Map<string, string | null>();
  for (const l of before ?? []) if (!pairs.has(l.horse_id) || (!pairs.get(l.horse_id) && l.relationship)) pairs.set(l.horse_id, l.relationship);
  if (pairs.size) {
    const { data: horses } = await supabaseAdmin.from("horses").select("id, club_id").in("id", [...pairs.keys()]);
    await supabaseAdmin.from("rider_horses").delete().eq("rider_id", riderId);
    const rows = (horses ?? []).map((h) => ({ club_id: h.club_id, rider_id: riderId, horse_id: h.id, relationship: pairs.get(h.id) ?? null }));
    if (rows.length) {
      const { error: insErr } = await supabaseAdmin.from("rider_horses").insert(rows);
      if (insErr) throw new Error(`Jinete movido, pero no se pudieron conservar sus caballos: ${insErr.message}`);
    }
  }
  revalidatePath(`/club/riders/${riderId}`);
  revalidatePath("/club/riders");
  revalidatePath("/club/horses");
  revalidatePath("/club");
  for (const id of pairs.keys()) revalidatePath(`/club/horses/${id}`);
  return (data ?? {}) as Record<string, unknown>;
}
