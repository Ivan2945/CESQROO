"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { linkCatalog, linkCatalogSafe, type CatalogKind, type LinkSummary } from "@/lib/catalog/link";
import { nameKey } from "@/lib/memberships/bulkMatch";

type Res<T> = { ok: true; data: T; message?: string } | { ok: false; message: string };

type Review = {
  id: string;
  kind: CatalogKind;
  show_id: string;
  target_id: string | null;
  club_id: string | null;
  typed_name: string;
  created_record: boolean;
  event_id: string | null;
  resolved_at: string | null;
};

const SHOW_TABLE: Record<CatalogKind, { table: string; col: string }> = {
  club: { table: "show_clubs", col: "circuit_club_id" },
  rider: { table: "show_riders", col: "circuit_rider_id" },
  horse: { table: "show_horses", col: "circuit_horse_id" },
};

const TARGET_TABLE: Record<CatalogKind, string> = { club: "clubs", rider: "riders", horse: "horses" };

function refresh() {
  revalidatePath("/admin/por-revisar");
}

async function load(id: string) {
  const { data, error } = await supabaseAdmin
    .from("catalog_review")
    .select("id, kind, show_id, target_id, club_id, typed_name, created_record, event_id, resolved_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Registro no encontrado.");
  if (data.resolved_at) throw new Error("Este registro ya fue revisado.");
  return data as Review;
}

async function resolve(ids: string[], userId: string) {
  await supabaseAdmin.from("catalog_review").update({ resolved_at: new Date().toISOString(), resolved_by: userId }).in("id", ids);
}

async function siblings(r: Review) {
  let q = supabaseAdmin
    .from("catalog_review")
    .select("id, kind, show_id, target_id, club_id, typed_name, created_record, event_id, resolved_at")
    .eq("kind", r.kind)
    .is("resolved_at", null)
    .neq("id", r.id);
  q = r.club_id ? q.eq("club_id", r.club_id) : q.is("club_id", null);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const key = nameKey(r.typed_name);
  return ((data ?? []) as Review[]).filter((x) => nameKey(x.typed_name) === key);
}

async function count(table: string, col: string, id: string) {
  const { count: n } = await supabaseAdmin.from(table).select("*", { count: "exact", head: true }).eq(col, id);
  return n ?? 0;
}

async function removeIfUnused(kind: CatalogKind, id: string, mergeInto: string | null) {
  if (kind === "club") {
    if (mergeInto) {
      await supabaseAdmin.from("riders").update({ club_id: mergeInto }).eq("club_id", id);
      await supabaseAdmin.from("horses").update({ club_id: mergeInto }).eq("club_id", id);
      await supabaseAdmin.from("rider_horses").update({ club_id: mergeInto }).eq("club_id", id);
      await supabaseAdmin.from("show_clubs").update({ circuit_club_id: mergeInto }).eq("circuit_club_id", id);
      await supabaseAdmin.from("catalog_review").update({ club_id: mergeInto }).eq("club_id", id);
    }
    const used =
      (await count("show_clubs", "circuit_club_id", id)) +
      (await count("riders", "club_id", id)) +
      (await count("horses", "club_id", id)) +
      (await count("profiles", "club_id", id));
    if (!used) await supabaseAdmin.from("clubs").delete().eq("id", id);
    return;
  }
  if (kind === "rider") {
    const used = (await count("show_riders", "circuit_rider_id", id)) + (await count("circuit_memberships", "rider_id", id));
    if (used) return;
    await supabaseAdmin.from("rider_horses").delete().eq("rider_id", id);
    await supabaseAdmin.from("riders").delete().eq("id", id);
    return;
  }
  const used =
    (await count("show_horses", "circuit_horse_id", id)) +
    (await count("circuit_membership_horses", "horse_id", id)) +
    (await count("horse_tests", "horse_id", id));
  if (used) return;
  await supabaseAdmin.from("rider_horses").delete().eq("horse_id", id);
  await supabaseAdmin.from("horses").delete().eq("id", id);
}

export async function connectAllAction(): Promise<Res<LinkSummary>> {
  try {
    await requireAdmin();
    const s = await linkCatalog();
    refresh();
    return { ok: true, data: s };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error al conectar." };
  }
}

export async function confirmReviewsAction(ids: string[]): Promise<Res<number>> {
  try {
    const { userId } = await requireAdmin();
    if (!ids.length) return { ok: false, message: "Nada seleccionado." };
    const { data, error } = await supabaseAdmin
      .from("catalog_review")
      .select("id, kind, show_id, target_id, club_id, typed_name, created_record, event_id, resolved_at")
      .in("id", ids)
      .is("resolved_at", null);
    if (error) return { ok: false, message: error.message };
    const rows = ((data ?? []) as Review[]).filter((r) => r.target_id);
    if (!rows.length) return { ok: false, message: "Los seleccionados no tienen conexión que confirmar." };
    const all = new Set(rows.map((r) => r.id));
    for (const r of rows) for (const sib of await siblings(r)) if (sib.target_id === r.target_id) all.add(sib.id);
    await resolve([...all], userId);
    refresh();
    return { ok: true, data: all.size, message: `${all.size} confirmados.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function relinkReviewAction(id: string, targetId: string): Promise<Res<null>> {
  try {
    const { userId } = await requireAdmin();
    const r = await load(id);
    if (!targetId) return { ok: false, message: "Seleccione a quién conectar." };
    const { data: target } = await supabaseAdmin.from(TARGET_TABLE[r.kind]).select("id").eq("id", targetId).maybeSingle();
    if (!target) return { ok: false, message: "Registro destino no encontrado." };

    const { table, col } = SHOW_TABLE[r.kind];
    const group = [r, ...(await siblings(r))];
    const oldTargets = new Set<string>();

    let mergedShow = 0;
    for (const g of group) {
      const { data: how, error } = await supabaseAdmin.rpc("attach_show_record", { p_kind: r.kind, p_show: g.show_id, p_target: targetId });
      if (error) return { ok: false, message: error.message };
      if (how === "merged") mergedShow += 1;
      if (g.target_id && g.target_id !== targetId && g.created_record) oldTargets.add(g.target_id);
    }

    for (const old of oldTargets) {
      const { data: others } = await supabaseAdmin.from(table).select("id").eq(col, old);
      for (const o of others ?? []) {
        const { data: how, error } = await supabaseAdmin.rpc("attach_show_record", { p_kind: r.kind, p_show: o.id, p_target: targetId });
        if (error) return { ok: false, message: error.message };
        if (how === "merged") mergedShow += 1;
      }
      await supabaseAdmin
        .from("catalog_review")
        .update({ target_id: targetId, resolved_at: new Date().toISOString(), resolved_by: userId })
        .eq("kind", r.kind)
        .eq("target_id", old)
        .is("resolved_at", null);
      await removeIfUnused(r.kind, old, r.kind === "club" ? targetId : null);
    }

    const { error: resErr } = await supabaseAdmin
      .from("catalog_review")
      .update({ target_id: targetId, resolved_at: new Date().toISOString(), resolved_by: userId })
      .in("id", group.map((g) => g.id));
    if (resErr) return { ok: false, message: resErr.message };

    const events = [...new Set(group.map((g) => g.event_id).filter(Boolean))] as string[];
    if (events.length) after(async () => {
      for (const ev of events) await linkCatalogSafe(ev);
    });
    refresh();
    const parts = [group.length > 1 ? `Conectado (${group.length} registros con el mismo nombre)` : "Conectado"];
    if (mergedShow) parts.push(`${mergedShow} inscripción(es) unificadas con el registro de show existente`);
    return { ok: true, data: null, message: parts.join(" · ") + "." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function createNewFromReviewAction(id: string): Promise<Res<null>> {
  try {
    const { userId } = await requireAdmin();
    const r = await load(id);
    if (r.created_record) return { ok: false, message: "Este registro ya es nuevo." };
    if (r.kind !== "club" && !r.club_id) return { ok: false, message: "Primero conecte el club de este registro." };

    const name = r.typed_name.trim().replace(/\s+/g, " ");
    let insert: Record<string, string>;
    if (r.kind === "club") insert = { name, kind: "visitante" };
    else if (r.kind === "rider") {
      const parts = name.split(" ");
      insert = { club_id: r.club_id!, full_name: name, first_name: parts[0] ?? "", last_name: parts.slice(1).join(" "), status: "active" };
    } else insert = { club_id: r.club_id!, name, status: "active" };

    const { data, error } = await supabaseAdmin.from(TARGET_TABLE[r.kind]).insert(insert).select("id").single();
    if (error || !data) return { ok: false, message: error?.message ?? "No se pudo crear." };

    const { table, col } = SHOW_TABLE[r.kind];
    await supabaseAdmin.from(table).update({ [col]: data.id }).eq("id", r.show_id);
    await supabaseAdmin
      .from("catalog_review")
      .update({ target_id: data.id, created_record: true, reason: "new", resolved_at: new Date().toISOString(), resolved_by: userId })
      .eq("id", id);
    if (r.event_id) after(() => linkCatalogSafe(r.event_id!));
    refresh();
    return { ok: true, data: null, message: "Creado y conectado." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function ignoreReviewsAction(ids: string[]): Promise<Res<number>> {
  try {
    const { userId } = await requireAdmin();
    if (!ids.length) return { ok: false, message: "Nada seleccionado." };
    await resolve(ids, userId);
    refresh();
    return { ok: true, data: ids.length, message: `${ids.length} ignorado(s).` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}
