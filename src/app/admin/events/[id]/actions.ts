"use server";

import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabaseServer";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { dayCommitted, type DayStateMap } from "@/lib/events/locks";
import { binomioDayKey } from "@/lib/events/classCounts";
import type { ActionResult } from "@/lib/types/actions";
import { canManageEvent } from "@/lib/auth/eventAccess";
import { after } from "next/server";
import { linkCatalogSafe } from "@/lib/catalog/link";

async function isAdminUser() {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data: isAdmin } = await supabase.rpc("is_admin");
  return !!isAdmin;
}

export async function deleteSubmissionAction(
  submissionId: string,
  eventId: string
): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede eliminar inscripciones." };

  const { data: subEntries } = await supabaseAdmin
    .from("event_entries").select("id").eq("submission_id", submissionId);
  const entryIds = (subEntries ?? []).map((e) => e.id);

  if (entryIds.length) {
    await supabaseAdmin.from("event_results").delete().in("entry_id", entryIds);

    const { data: setups } = await supabaseAdmin
      .from("event_class_setup").select("id, start_order").eq("event_id", eventId);
    const drop = new Set(entryIds);
    for (const s of setups ?? []) {
      const so = (s.start_order as { entry_id: string; no: number | string }[] | null) ?? [];
      if (so.some((o) => drop.has(o.entry_id))) {
        await supabaseAdmin.from("event_class_setup").update({ start_order: so.filter((o) => !drop.has(o.entry_id)) }).eq("id", s.id);
      }
    }

    const { error: entErr } = await supabaseAdmin.from("event_entries").delete().in("id", entryIds);
    if (entErr) return { ok: false, message: entErr.message };
  }

  const { error } = await supabaseAdmin.from("event_submissions").delete().eq("id", submissionId);
  if (error) return { ok: false, message: error.message };

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/admin/events");
  return { ok: true, data: undefined, message: "Inscripción eliminada." };
}

// Delete a single participation (entry).
export async function deleteEntryAction(
  entryId: string,
  eventId: string
): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede eliminar participaciones." };

  const { error } = await supabaseAdmin.from("event_entries").delete().eq("id", entryId);
  if (error) return { ok: false, message: error.message };

  // Also strip it from any committed start order so it doesn't linger as a
  // ghost row (and so nothing tries to score a non-existent binomio).
  const { data: setups } = await supabaseAdmin
    .from("event_class_setup").select("id, start_order").eq("event_id", eventId);
  for (const s of setups ?? []) {
    const so = (s.start_order as { entry_id: string; no: number | string }[] | null) ?? [];
    if (so.some((o) => o.entry_id === entryId)) {
      await supabaseAdmin.from("event_class_setup").update({ start_order: so.filter((o) => o.entry_id !== entryId) }).eq("id", s.id);
    }
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/admin/events");
  return { ok: true, data: undefined, message: "Participación eliminada." };
}

export async function removeUnscoredDuplicatesAction(eventId: string): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede resolver duplicados." };

  const { data: ents } = await supabaseAdmin
    .from("event_entries")
    .select("id, rider_id, horse_id, rider_name, horse_name, height, days, section, status")
    .eq("event_id", eventId);
  const active = (ents ?? []).filter((e) => (e.status ?? "active") !== "cancelled");

  const { data: res } = await supabaseAdmin
    .from("event_results").select("entry_id, height, day, r1_status").eq("event_id", eventId);
  const resForDay = new Set((res ?? []).map((r) => `${r.entry_id}|${r.height}|${r.day}`));
  const npForDay = new Set((res ?? []).filter((r) => r.r1_status === "NP").map((r) => `${r.entry_id}|${r.height}|${r.day}`));
  const anyResult = new Set((res ?? []).map((r) => r.entry_id));

  const groups = new Map<string, { id: string; height: string; day: string }[]>();
  for (const e of active) {
    const rk = e.rider_id || `n:${(e.rider_name || "").trim().toUpperCase()}`;
    const hk = e.horse_id || `n:${(e.horse_name || "").trim().toUpperCase()}`;
    const sec = (e.section || "").trim().toUpperCase();
    for (const day of Array.isArray(e.days) ? e.days : []) {
      if (npForDay.has(`${e.id}|${e.height}|${day}`)) continue;
      const key = `${rk}|${hk}|${e.height}|${day}|${sec}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push({ id: e.id, height: e.height, day });
    }
  }

  const toDelete = new Set<string>();
  let review = 0;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const scored = members.filter((m) => resForDay.has(`${m.id}|${m.height}|${m.day}`));
    if (scored.length === 0) { review += 1; continue; }
    for (const m of members) {
      const isScored = resForDay.has(`${m.id}|${m.height}|${m.day}`);
      if (isScored) continue;
      if (!anyResult.has(m.id)) toDelete.add(m.id);
      else review += 1;
    }
  }

  const ids = [...toDelete];
  if (ids.length) {
    const { data: setups } = await supabaseAdmin
      .from("event_class_setup").select("id, start_order").eq("event_id", eventId);
    for (const s of setups ?? []) {
      const so = (s.start_order as { entry_id: string; no: number | string }[] | null) ?? [];
      const kept = so.filter((o) => !toDelete.has(o.entry_id));
      if (kept.length !== so.length) await supabaseAdmin.from("event_class_setup").update({ start_order: kept }).eq("id", s.id);
    }
    const { error } = await supabaseAdmin.from("event_entries").delete().in("id", ids);
    if (error) return { ok: false, message: error.message };
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/admin/events");

  const parts: string[] = [];
  if (ids.length) parts.push(`${ids.length} duplicado(s) sin calificar eliminado(s)`);
  if (review) parts.push(`${review} requieren revisión manual (ninguno o ambos con resultado)`);
  return {
    ok: true,
    data: undefined,
    message: parts.length ? `Duplicados resueltos: ${parts.join("; ")}.` : "No se encontraron duplicados sin calificar.",
  };
}

export async function cleanupGhostsAction(eventId: string): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede limpiar inscripciones fantasma." };

  const { data: subs } = await supabaseAdmin.from("event_submissions").select("id").eq("event_id", eventId);
  const validSubs = new Set((subs ?? []).map((s) => s.id));
  const { data: ents } = await supabaseAdmin
    .from("event_entries").select("id, submission_id, height, days, rider_name").eq("event_id", eventId);
  const liveIds = new Set((ents ?? []).map((e) => e.id));
  const liveById = new Map((ents ?? []).map((e) => [e.id, e]));

  const orphanIds = (ents ?? []).filter((e) => !e.submission_id || !validSubs.has(e.submission_id)).map((e) => e.id);
  if (orphanIds.length) {
    await supabaseAdmin.from("event_results").delete().in("entry_id", orphanIds);
    const { error } = await supabaseAdmin.from("event_entries").delete().in("id", orphanIds);
    if (error) return { ok: false, message: error.message };
    orphanIds.forEach((id) => liveIds.delete(id));
  }

  const { data: resRows } = await supabaseAdmin.from("event_results").select("id, entry_id, height").eq("event_id", eventId);
  const badResultIds = (resRows ?? [])
    .filter((r) => {
      const e = liveById.get(r.entry_id);
      return !e || r.height !== e.height;
    })
    .map((r) => r.id);
  if (badResultIds.length) await supabaseAdmin.from("event_results").delete().in("id", badResultIds);

  const { data: setups } = await supabaseAdmin
    .from("event_class_setup").select("id, height, day, start_order").eq("event_id", eventId);
  const ghosts: string[] = [];
  const moved: string[] = [];
  for (const s of setups ?? []) {
    const so = (s.start_order as { entry_id: string; no: number | string }[] | null) ?? [];
    const belongs = (entryId: string) => {
      const e = liveById.get(entryId);
      return !!e && e.height === s.height && (Array.isArray(e.days) ? e.days : []).includes(s.day);
    };
    const kept = so.filter((o) => belongs(o.entry_id));
    if (kept.length !== so.length) {
      for (const o of so) {
        if (belongs(o.entry_id)) continue;
        const e = liveById.get(o.entry_id);
        if (!e) ghosts.push(`${s.height}/${s.day} #${o.no}`);
        else moved.push(`${e.rider_name} (${s.height}/${s.day} #${o.no} → ahora ${e.height}/${(Array.isArray(e.days) ? e.days : []).join(", ") || "sin día"})`);
      }
      await supabaseAdmin.from("event_class_setup").update({ start_order: kept }).eq("id", s.id);
    }
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/admin/events");

  const parts: string[] = [];
  if (orphanIds.length) parts.push(`${orphanIds.length} inscripción(es) huérfana(s) eliminada(s)`);
  if (badResultIds.length) parts.push(`${badResultIds.length} resultado(s) huérfano(s)/desubicado(s) eliminado(s)`);
  if (ghosts.length) parts.push(`${ghosts.length} referencia(s) fantasma eliminada(s) (${ghosts.join(", ")})`);
  if (moved.length) parts.push(`${moved.length} en el orden de salida que ya no pertenecen a su clase, retiradas: ${moved.join("; ")}`);
  return {
    ok: true,
    data: undefined,
    message: parts.length ? `Limpieza completada: ${parts.join("; ")}.` : "No se encontraron inscripciones fantasma.",
  };
}

// One-time migration for an event: split every multi-day entry into one row per
// day so each day is fully independent. Keeps the first day on the original row,
// clones the rest, moves that day's results to the clone, and repoints the day's
// committed start order. Safe to run more than once (no-op once all are single-day).
export async function splitMultiDayEntriesAction(eventId: string): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede dividir inscripciones." };

  const { data: ents } = await supabaseAdmin
    .from("event_entries")
    .select("id, submission_id, club_id, rider_id, horse_id, rider_name, horse_name, height, section, days, circuit, discount, nomination, status, is_extemp")
    .eq("event_id", eventId);
  const multi = (ents ?? []).filter((e) => Array.isArray(e.days) && e.days.length > 1);
  if (!multi.length) return { ok: true, data: undefined, message: "No hay inscripciones multi-día para dividir." };

  let createdRows = 0;
  for (const e of multi) {
    const days = e.days as string[];
    const [first, ...rest] = days;
    const { error: upErr } = await supabaseAdmin.from("event_entries").update({ days: [first] }).eq("id", e.id);
    if (upErr) return { ok: false, message: upErr.message };
    for (const d of rest) {
      const { data: clone, error: insErr } = await supabaseAdmin
        .from("event_entries")
        .insert({
          submission_id: e.submission_id,
          event_id: eventId,
          club_id: e.club_id,
          rider_id: e.rider_id,
          horse_id: e.horse_id,
          rider_name: e.rider_name,
          horse_name: e.horse_name,
          height: e.height,
          section: e.section,
          days: [d],
          circuit: e.circuit,
          discount: e.discount,
          nomination: e.nomination ?? false,
          status: e.status ?? "active",
          is_extemp: e.is_extemp ?? false,
        })
        .select("id")
        .single();
      if (insErr || !clone) return { ok: false, message: "No se pudo dividir: " + (insErr?.message ?? "") };
      createdRows += 1;

      // Move that day's results onto the new row.
      await supabaseAdmin
        .from("event_results")
        .update({ entry_id: clone.id })
        .eq("event_id", eventId)
        .eq("entry_id", e.id)
        .eq("day", d);

      // Repoint the committed start order for that class/day.
      const { data: setup } = await supabaseAdmin
        .from("event_class_setup")
        .select("id, start_order")
        .eq("event_id", eventId)
        .eq("height", e.height)
        .eq("day", d)
        .maybeSingle();
      const so = (setup?.start_order as { entry_id: string; no: number | string }[] | null) ?? null;
      if (so && so.some((o) => o.entry_id === e.id)) {
        const next = so.map((o) => (o.entry_id === e.id ? { ...o, entry_id: clone.id } : o));
        await supabaseAdmin.from("event_class_setup").update({ start_order: next }).eq("id", setup!.id);
      }
    }
  }

  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath("/admin/events");
  return {
    ok: true,
    data: undefined,
    message: `${multi.length} inscripción(es) multi-día divididas en participaciones por día (${createdRows} fila(s) nueva(s)).`,
  };
}

// Admin: manually add a participation (binomio) to any club. Picks an existing
// rider/horse (by id) or creates one by name; attaches to the club's single
// submission (creating it if needed); positions in a committed start order.
export type AddEntryInput = {
  eventId: string;
  clubId: string;
  riderId?: string | null;
  riderName: string;
  horseId?: string | null;
  horseName: string;
  height: string;
  section: string;
  days: string[];
  isExtemp: boolean;
  nomination?: boolean;
};

export async function addEntryAction(input: AddEntryInput): Promise<ActionResult<void>> {
  if (!(await canManageEvent(input.eventId))) return { ok: false, message: "Solo un administrador del evento puede agregar participaciones." };
  const rider = input.riderName.trim();
  const horse = input.horseName.trim();
  if (!input.clubId) return { ok: false, message: "Seleccione un club." };
  if (!rider || !horse) return { ok: false, message: "Escriba jinete y caballo." };
  if (!input.height || !input.section) return { ok: false, message: "Elija altura y sección." };
  if (!Array.isArray(input.days) || input.days.length === 0) return { ok: false, message: "Elija al menos un día." };

  const { data: event } = await supabaseAdmin.from("events").select("id, config").eq("id", input.eventId).single();
  if (!event) return { ok: false, message: "Evento no encontrado." };
  const extempSections: string[] = Array.isArray(event.config?.extempSections) ? event.config.extempSections : ["Training", "FC"];

  const { data: club } = await supabaseAdmin.from("show_clubs").select("id, name").eq("id", input.clubId).single();
  if (!club) return { ok: false, message: "Club no encontrado." };

  // Duplicate lock: same rider + horse + section may not be in a class on a day twice.
  const { data: existingForDup } = await supabaseAdmin
    .from("event_entries")
    .select("rider_id, horse_id, rider_name, horse_name, height, section, days, status")
    .eq("event_id", event.id);
  const takenKeys = new Set<string>();
  for (const e of existingForDup ?? []) {
    if ((e.status ?? "active") === "cancelled") continue;
    for (const d of Array.isArray(e.days) ? e.days : []) takenKeys.add(binomioDayKey(e, d));
  }
  const dupMeta = { rider_id: input.riderId || null, rider_name: rider, horse_id: input.horseId || null, horse_name: horse, height: input.height, section: input.section };
  const dupDays = input.days.filter((d) => takenKeys.has(binomioDayKey(dupMeta, d)));
  if (dupDays.length) {
    return { ok: false, message: `No se permiten duplicados: ${rider} / ${horse} ya está inscrito en ${input.height} ${input.section} (${dupDays.join(", ")}).` };
  }

  // Resolve rider
  let riderId = input.riderId || null;
  if (!riderId) {
    const parts = rider.split(/\s+/);
    const { data: nr } = await supabaseAdmin.from("show_riders").insert({ first_name: parts[0] ?? "", last_name: parts.slice(1).join(" "), full_name: rider }).select("id").single();
    riderId = nr?.id ?? null;
  }
  // Resolve horse
  let horseId = input.horseId || null;
  if (!horseId) {
    const { data: nh } = await supabaseAdmin.from("show_horses").insert({ name: horse }).select("id").single();
    horseId = nh?.id ?? null;
  }

  // One submission per club.
  const { data: subs } = await supabaseAdmin
    .from("event_submissions").select("id").eq("event_id", event.id).eq("club_id", club.id).order("created_at", { ascending: true }).limit(1);
  let submissionId = subs?.[0]?.id as string | undefined;
  if (!submissionId) {
    const { data: ns, error } = await supabaseAdmin.from("event_submissions").insert({ event_id: event.id, club_id: club.id, club_name: club.name }).select("id").single();
    if (error || !ns) return { ok: false, message: "No se pudo crear la inscripción del club." };
    submissionId = ns.id;
  }

  const { data: entry, error: entErr } = await supabaseAdmin
    .from("event_entries")
    .insert({ event_id: event.id, submission_id: submissionId, club_id: club.id, rider_id: riderId, horse_id: horseId, rider_name: rider, horse_name: horse, height: input.height, section: input.section, days: input.days, is_extemp: input.isExtemp, nomination: !!input.nomination, status: "active" })
    .select("id").single();
  if (entErr || !entry) return { ok: false, message: "No se pudo agregar: " + (entErr?.message ?? "") };

  // Position in any already-drawn class: Training/FC go to the END; every other
  // section goes to the FRONT, numbered 1A, 1B, 1C…
  type StartItem = { entry_id: string; no: number | string };
  for (const d of input.days) {
    const { data: setupRow } = await supabaseAdmin.from("event_class_setup").select("id, start_order, status").eq("event_id", event.id).eq("height", input.height).eq("day", d).maybeSingle();
    const existing = (setupRow?.start_order as StartItem[] | null) ?? [];
    if (!setupRow || existing.length === 0) continue;
    let start_order: StartItem[];
    if (extempSections.includes(input.section)) {
      const maxNum = existing.reduce((m, o) => { const n = Number(o.no); return Number.isFinite(n) && n > m ? n : m; }, 0);
      start_order = [...existing, { entry_id: entry.id, no: maxNum + 1 }];
    } else {
      const frontLetter = existing.filter((o) => /^1[A-Za-z]+$/.test(String(o.no))).length;
      start_order = [{ entry_id: entry.id, no: `1${String.fromCharCode(65 + frontLetter)}` }, ...existing];
    }
    await supabaseAdmin.from("event_class_setup").update({ start_order }).eq("id", setupRow.id);
  }

  after(() => linkCatalogSafe(input.eventId));
  revalidatePath(`/admin/events/${input.eventId}`);
  revalidatePath(`/admin/admon-eventos/${input.eventId}`);
  return { ok: true, data: undefined, message: "Participación agregada." };
}

// Merge duplicate submissions: when a club submitted multiple forms, fold them
// into one. SAFE — entries are REASSIGNED to the club's earliest submission, not
// deleted; only the now-empty extra submission rows are removed.
export async function mergeDuplicateSubmissionsAction(eventId: string): Promise<ActionResult<{ merged: number }>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede combinar inscripciones." };

  const { data: subs } = await supabaseAdmin
    .from("event_submissions")
    .select("id, club_id, created_at")
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });
  if (!subs || subs.length === 0) return { ok: true, data: { merged: 0 }, message: "Sin inscripciones." };

  // Group by club; keep the earliest submission per club as the target.
  const byClub = new Map<string, { id: string }[]>();
  for (const s of subs) {
    if (!s.club_id) continue;
    (byClub.get(s.club_id) ?? byClub.set(s.club_id, []).get(s.club_id)!).push(s);
  }

  let merged = 0;
  for (const group of byClub.values()) {
    if (group.length < 2) continue;
    const target = group[0].id;
    const dupes = group.slice(1).map((g) => g.id);
    // Move every entry from the duplicates onto the target submission.
    const { error: moveErr } = await supabaseAdmin
      .from("event_entries").update({ submission_id: target }).in("submission_id", dupes);
    if (moveErr) return { ok: false, message: "No se pudieron mover las participaciones: " + moveErr.message };
    // Remove the now-empty duplicate submission rows (entries already moved).
    const { error: delErr } = await supabaseAdmin.from("event_submissions").delete().in("id", dupes);
    if (delErr) return { ok: false, message: "No se pudieron eliminar duplicados: " + delErr.message };
    merged += dupes.length;
  }

  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true, data: { merged }, message: merged === 0 ? "No había duplicados." : `Se combinaron ${merged} inscripción(es) duplicada(s).` };
}

// Manually edit a participation (admin fix-ups: wrong name, mistyped horse,
// wrong class/section/days). Updates the entry, and — so the correction shows up
// everywhere — also renames the linked show rider/horse record when its name
// changed. Pass renameRecord=false to change only this entry's snapshot.
export type EditEntryInput = {
  entryId: string;
  eventId: string;
  riderName: string;
  horseName: string;
  riderId?: string | null; // set when an EXISTING rider was picked -> re-point
  horseId?: string | null;
  height: string;
  section: string;
  days: string[];
  circuit: boolean;
  discount: boolean;
  nomination: boolean;
  renameRecord: boolean;
  clubId?: string | null; // move the entry to this club (reuses/creates its submission)
};

export async function updateEntryAction(input: EditEntryInput): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede editar participaciones." };

  const rider = input.riderName.trim();
  const horse = input.horseName.trim();
  if (!rider || !horse) return { ok: false, message: "Jinete y caballo no pueden estar vacíos." };
  if (!input.height || !input.section) return { ok: false, message: "Elija altura y sección." };
  if (!Array.isArray(input.days) || input.days.length === 0) return { ok: false, message: "Elija al menos un día." };

  const { data: entry } = await supabaseAdmin
    .from("event_entries")
    .select("id, rider_id, horse_id, club_id")
    .eq("id", input.entryId)
    .single();
  if (!entry) return { ok: false, message: "Participación no encontrada." };

  // Move to a different club: reuse that club's submission for this event (or
  // create it) and re-point the entry's club_id + submission_id.
  let clubPatch: { club_id: string; submission_id: string } | null = null;
  if (input.clubId && input.clubId !== entry.club_id) {
    const { data: club } = await supabaseAdmin.from("show_clubs").select("id, name").eq("id", input.clubId).single();
    if (!club) return { ok: false, message: "Club destino no encontrado." };
    const { data: subs } = await supabaseAdmin
      .from("event_submissions").select("id").eq("event_id", input.eventId).eq("club_id", club.id)
      .order("created_at", { ascending: true }).limit(1);
    let submissionId = subs?.[0]?.id as string | undefined;
    if (!submissionId) {
      const { data: ns, error } = await supabaseAdmin
        .from("event_submissions").insert({ event_id: input.eventId, club_id: club.id, club_name: club.name }).select("id").single();
      if (error || !ns) return { ok: false, message: "No se pudo crear la inscripción del club destino." };
      submissionId = ns.id;
    }
    clubPatch = { club_id: club.id, submission_id: submissionId! };
  }

  // Re-point to a different EXISTING rider/horse when one was picked from the list.
  const riderRepoint = !!input.riderId && input.riderId !== entry.rider_id;
  const horseRepoint = !!input.horseId && input.horseId !== entry.horse_id;

  // Duplicate lock: the edited combination must not collide with ANOTHER active entry.
  const effRiderId = riderRepoint ? input.riderId! : entry.rider_id;
  const effHorseId = horseRepoint ? input.horseId! : entry.horse_id;
  const { data: othersForDup } = await supabaseAdmin
    .from("event_entries")
    .select("id, rider_id, horse_id, rider_name, horse_name, height, section, days, status")
    .eq("event_id", input.eventId);
  const takenKeys = new Set<string>();
  for (const e of othersForDup ?? []) {
    if (e.id === input.entryId || (e.status ?? "active") === "cancelled") continue;
    for (const d of Array.isArray(e.days) ? e.days : []) takenKeys.add(binomioDayKey(e, d));
  }
  const dupMeta = { rider_id: effRiderId, rider_name: rider, horse_id: effHorseId, horse_name: horse, height: input.height, section: input.section };
  const dupDays = input.days.filter((d) => takenKeys.has(binomioDayKey(dupMeta, d)));
  if (dupDays.length) {
    return { ok: false, message: `No se permiten duplicados: ${rider} / ${horse} ya está inscrito en ${input.height} ${input.section} (${dupDays.join(", ")}).` };
  }

  const { error } = await supabaseAdmin
    .from("event_entries")
    .update({
      rider_name: rider,
      horse_name: horse,
      height: input.height,
      section: input.section,
      days: input.days,
      circuit: input.circuit,
      discount: input.discount,
      nomination: input.nomination,
      ...(riderRepoint ? { rider_id: input.riderId } : {}),
      ...(horseRepoint ? { horse_id: input.horseId } : {}),
      ...(clubPatch ?? {}),
    })
    .eq("id", input.entryId);
  if (error) return { ok: false, message: error.message };

  // Propagate typed name corrections to the canonical record — but ONLY when not
  // re-pointing (a re-point should never rename the previously-linked rider/horse).
  if (input.renameRecord) {
    if (!riderRepoint && entry.rider_id) {
      const parts = rider.split(/\s+/);
      await supabaseAdmin
        .from("show_riders")
        .update({ first_name: parts[0] ?? "", last_name: parts.slice(1).join(" "), full_name: rider })
        .eq("id", entry.rider_id);
    }
    if (!horseRepoint && entry.horse_id) {
      await supabaseAdmin.from("show_horses").update({ name: horse }).eq("id", entry.horse_id);
    }
  }

  after(() => linkCatalogSafe(input.eventId));
  revalidatePath(`/admin/events/${input.eventId}`);
  return { ok: true, data: undefined, message: "Participación actualizada." };
}

// Edit a submission's contact info (club rep / coach / phone / email). Handy
// for imported sign-ups that came in without an email — adding one lets that
// club use the self-service editor (which looks up by club + email).
export type EditSubmissionInput = {
  submissionId: string;
  eventId: string;
  representative: string;
  coach: string;
  phone: string;
  email: string;
};

export async function updateSubmissionAction(input: EditSubmissionInput): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede editar la inscripción." };
  const { error } = await supabaseAdmin
    .from("event_submissions")
    .update({
      representative: input.representative.trim() || null,
      coach: input.coach.trim() || null,
      phone: input.phone.trim() || null,
      email: input.email.trim().toLowerCase() || null,
    })
    .eq("id", input.submissionId);
  if (error) return { ok: false, message: error.message };
  revalidatePath(`/admin/events/${input.eventId}`);
  return { ok: true, data: undefined, message: "Contacto actualizado." };
}

// Cancel / restore a participation (keeps the row, affects billing).
export async function setEntryDayCancelledAction(
  entryId: string,
  eventId: string,
  day: string,
  cancel: boolean
): Promise<ActionResult<void>> {
  if (!(await isAdminUser())) return { ok: false, message: "Solo un administrador puede cambiar el estado." };

  if (!cancel) {
    const { error } = await supabaseAdmin.from("event_entries").update({ status: "active" }).eq("id", entryId);
    if (error) return { ok: false, message: error.message };
    // Cancelling marks the rider as a no-show (NP) for scoring; restoring must
    // clear those NP marks so the entry is billed/counted again. Otherwise the
    // statement sees every day as a no-show and charges nothing.
    await supabaseAdmin
      .from("event_results")
      .delete()
      .eq("event_id", eventId)
      .eq("entry_id", entryId)
      .eq("r1_status", "NP");
    revalidatePath(`/admin/events/${eventId}`);
    return { ok: true, data: undefined, message: "Restaurada." };
  }

  const { data: e } = await supabaseAdmin
    .from("event_entries")
    .select("id, submission_id, club_id, rider_id, horse_id, rider_name, horse_name, height, section, days, circuit, discount, nomination, status, is_extemp")
    .eq("id", entryId)
    .single();
  if (!e) return { ok: false, message: "Participación no encontrada." };
  if ((e.status ?? "active") === "cancelled") return { ok: true, data: undefined, message: "Ya estaba cancelada." };

  const all = Array.isArray(e.days) ? e.days : [];
  const remaining = all.filter((d) => d !== day);

  if (remaining.length === 0) {
    const { error } = await supabaseAdmin.from("event_entries").update({ status: "cancelled" }).eq("id", entryId);
    if (error) return { ok: false, message: error.message };
    revalidatePath(`/admin/events/${eventId}`);
    return { ok: true, data: undefined, message: "Cancelada." };
  }

  const { error: upErr } = await supabaseAdmin.from("event_entries").update({ days: remaining }).eq("id", entryId);
  if (upErr) return { ok: false, message: upErr.message };

  const { data: clone, error: insErr } = await supabaseAdmin
    .from("event_entries")
    .insert({
      submission_id: e.submission_id,
      event_id: eventId,
      club_id: e.club_id,
      rider_id: e.rider_id,
      horse_id: e.horse_id,
      rider_name: e.rider_name,
      horse_name: e.horse_name,
      height: e.height,
      section: e.section,
      days: [day],
      circuit: e.circuit,
      discount: e.discount,
      nomination: e.nomination ?? false,
      status: "cancelled",
      is_extemp: e.is_extemp ?? false,
    })
    .select("id")
    .single();
  if (insErr || !clone) return { ok: false, message: insErr?.message ?? "No se pudo cancelar." };

  const { data: event } = await supabaseAdmin.from("events").select("day_state").eq("id", eventId).single();
  const dayState = (event?.day_state ?? {}) as DayStateMap;
  if (dayCommitted(dayState, day)) {
    const { data: setup } = await supabaseAdmin
      .from("event_class_setup")
      .select("id, start_order")
      .eq("event_id", eventId)
      .eq("height", e.height)
      .eq("day", day)
      .maybeSingle();
    const so = setup?.start_order as { entry_id: string; no: number | string }[] | null;
    if (so) {
      const next = so.map((o) => (o.entry_id === entryId ? { ...o, entry_id: clone.id } : o));
      await supabaseAdmin.from("event_class_setup").update({ start_order: next }).eq("id", setup!.id);
    }
  }

  revalidatePath(`/admin/events/${eventId}`);
  return { ok: true, data: undefined, message: "Cancelada." };
}
