import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeConfig, isAllowedSection, isSectionAllowedOnDay, isValidDay } from "@/lib/events/config";
import { buildClassStatusMap, lockedDays, type DayStateMap } from "@/lib/events/locks";
import type { UpdatePayload, EntryInput } from "@/lib/types/events";
import { after } from "next/server";
import { linkCatalogSafe } from "@/lib/catalog/link";
import { splitEntryByDay, uniqueDays } from "@/lib/events/splitDays";
import { newDuplicates, type DupEntry } from "@/lib/events/duplicates";

export const dynamic = "force-dynamic";

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

// POST /api/events/[slug]/update
// Edits/adds/deletes entries for a club, gated by the email used at sign-up.
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let body: UpdatePayload;
  try {
    body = (await req.json()) as UpdatePayload;
  } catch {
    return bad("Solicitud inválida.");
  }

  const clubId = (body.clubId || "").trim();
  const email = (body.email || "").trim().toLowerCase();
  if (!clubId || !email) return bad("Falta club o correo.");

  // ---- Event + config ----
  const { data: event } = await supabaseAdmin
    .from("events").select("id, is_open, config, day_state").eq("slug", slug).single();
  if (!event) return bad("Evento no encontrado.", 404);
  if (!event.is_open) return bad("Las inscripciones para este evento están cerradas.", 403);
  const config = normalizeConfig(event.config);

  // ---- Lock state: a day on an entry is frozen once committed or being judged.
  // Clubs can't edit/cancel a locked start (per-day) — only an admin can. ----
  const dayState = (event.day_state ?? {}) as DayStateMap;
  const { data: setupRows } = await supabaseAdmin
    .from("event_class_setup").select("height, day, status").eq("event_id", event.id);
  const classStatus = buildClassStatusMap(setupRows);

  // ---- Verify ownership: club + email must match a submission ----
  const { data: subs } = await supabaseAdmin
    .from("event_submissions")
    .select("id, email, created_at")
    .eq("event_id", event.id)
    .eq("club_id", clubId)
    .order("created_at", { ascending: false });
  const matched = (subs ?? []).filter((s) => (s.email || "").trim().toLowerCase() === email);
  if (matched.length === 0) return bad("No autorizado: club y correo no coinciden.", 403);

  const allowedSubIds = matched.map((s) => s.id);
  const targetSubmissionId = matched[0].id; // new entries attach here

  // ---- Snapshot the entries this request touches (to evaluate locks against
  // their CURRENT class/days, before any edit). ----
  type CurRow = DupEntry & { id: string; status: string | null };
  const touchedIds = [
    ...(Array.isArray(body.deletedEntryIds) ? body.deletedEntryIds : []),
    ...(Array.isArray(body.updatedEntries) ? body.updatedEntries.map((e) => e.id) : []),
  ].filter(Boolean);
  const curById = new Map<string, CurRow>();
  if (touchedIds.length) {
    const { data: curRows } = await supabaseAdmin
      .from("event_entries")
      .select("id, height, section, days, rider_id, horse_id, rider_name, horse_name, status")
      .in("id", touchedIds)
      .in("submission_id", allowedSubIds);
    for (const r of (curRows ?? []) as CurRow[]) curById.set(r.id, r);
  }
  const lockedFor = (r: CurRow | undefined) =>
    r ? lockedDays(dayState, classStatus, r.height, r.days) : [];

  // Name-snapshot caches; show riders/horses are looked up lazily by id.
  const riderMap = new Map<string, string>();
  const horseMap = new Map<string, string>();

  function validateEntry(e: EntryInput, n: number): string | null {
    const hasRider = !!e.riderId || (e.newRiderFirst?.trim() && e.newRiderLast?.trim());
    const hasHorse = !!e.horseId || !!e.newHorseName?.trim();
    if (!hasRider) return `Participación ${n}: seleccione o cree un jinete.`;
    if (!hasHorse) return `Participación ${n}: seleccione o cree un caballo.`;
    if (!isAllowedSection(config, e.height, e.section)) return `Participación ${n}: altura/sección no válida.`;
    if (!Array.isArray(e.days) || e.days.length === 0) return `Participación ${n}: elija al menos un día.`;
    if (!e.days.every((d) => isValidDay(config, d))) return `Participación ${n}: día no válido.`;
    const badDay = e.days.find((d) => !isSectionAllowedOnDay(config, e.height, e.section, d));
    if (badDay) return `Participación ${n}: la sección ${e.section} no está disponible en ${e.height} el ${badDay}.`;
    return null;
  }

  // Resolve rider/horse to ids + snapshot names (creating new ones as needed)
  async function resolveRider(e: EntryInput): Promise<{ id: string; name: string } | { error: string }> {
    if (e.riderId) {
      const cached = riderMap.get(e.riderId);
      if (cached) return { id: e.riderId, name: cached };
      const { data } = await supabaseAdmin
        .from("show_riders")
        .select("first_name, last_name, full_name")
        .eq("id", e.riderId)
        .single();
      if (!data) return { error: "jinete no encontrado." };
      const name = data.full_name || `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim();
      riderMap.set(e.riderId, name);
      return { id: e.riderId, name };
    }
    const first = e.newRiderFirst.trim();
    const last = e.newRiderLast.trim();
    const { data, error } = await supabaseAdmin
      .from("show_riders")
      .insert({ first_name: first, last_name: last, full_name: `${first} ${last}`.trim() })
      .select("id")
      .single();
    if (error || !data) return { error: "No se pudo crear el jinete." };
    riderMap.set(data.id, `${first} ${last}`.trim());
    return { id: data.id, name: `${first} ${last}`.trim() };
  }
  async function resolveHorse(e: EntryInput): Promise<{ id: string; name: string } | { error: string }> {
    if (e.horseId) {
      const cached = horseMap.get(e.horseId);
      if (cached) return { id: e.horseId, name: cached };
      const { data } = await supabaseAdmin.from("show_horses").select("name").eq("id", e.horseId).single();
      if (!data) return { error: "caballo no encontrado." };
      horseMap.set(e.horseId, data.name);
      return { id: e.horseId, name: data.name };
    }
    const name = e.newHorseName.trim();
    const { data, error } = await supabaseAdmin.from("show_horses").insert({ name }).select("id").single();
    if (error || !data) return { error: "No se pudo crear el caballo." };
    horseMap.set(data.id, name);
    return { id: data.id, name };
  }

  const isActive = (r: { status: string | null }) => (r.status ?? "active") !== "cancelled";
  const cancelledRow = [...curById.values()].find((r) => !isActive(r));
  if (cancelledRow) {
    return bad(
      `La participación de ${cancelledRow.rider_name} / ${cancelledRow.horse_name} está cancelada y no se puede editar ni eliminar. ` +
        `Recargue la página. No se guardó ningún cambio.`,
      409
    );
  }
  const { data: eventEntries, error: eventEntriesErr } = await supabaseAdmin
    .from("event_entries")
    .select("id, rider_id, horse_id, rider_name, horse_name, height, section, days, status")
    .eq("event_id", event.id);
  if (eventEntriesErr) return bad("No se pudieron revisar duplicados: " + eventEntriesErr.message, 500);
  const untouched = ((eventEntries ?? []) as CurRow[]).filter((r) => isActive(r) && !curById.has(r.id));

  const proposed: { next: DupEntry; previous: DupEntry | null }[] = [];
  const propose = async (e: EntryInput, previous: DupEntry | null): Promise<string | null> => {
    const rider = e.riderId ? await resolveRider(e) : { id: null, name: `${e.newRiderFirst ?? ""} ${e.newRiderLast ?? ""}`.trim() };
    if ("error" in rider) return rider.error;
    const horse = e.horseId ? await resolveHorse(e) : { id: null, name: (e.newHorseName ?? "").trim() };
    if ("error" in horse) return horse.error;
    proposed.push({
      next: { rider_id: rider.id, rider_name: rider.name, horse_id: horse.id, horse_name: horse.name, height: e.height, section: e.section, days: e.days },
      previous,
    });
    return null;
  };
  const removedIds = new Set(Array.isArray(body.deletedEntryIds) ? body.deletedEntryIds : []);
  for (const e of Array.isArray(body.updatedEntries) ? body.updatedEntries : []) {
    const cur = curById.get(e.id);
    if (!cur || removedIds.has(e.id)) continue;
    const err = await propose(e, cur);
    if (err) return bad(err);
  }
  for (const e of Array.isArray(body.addedEntries) ? body.addedEntries : []) {
    const err = await propose(e, null);
    if (err) return bad(err);
  }
  const duplicates = newDuplicates(untouched, proposed);
  if (duplicates.length > 0) {
    const list = duplicates.map(({ entry, day }) => `${entry.rider_name} / ${entry.horse_name} — ${entry.height} ${entry.section} (${day})`);
    return bad(`No se permiten duplicados. Ya está inscrito: ${list.join("; ")}. No se guardó ningún cambio.`, 409);
  }

  // ---- Deletes (only entries owned by this club+email) ----
  const deletedIds = Array.isArray(body.deletedEntryIds) ? body.deletedEntryIds : [];
  if (deletedIds.length > 0) {
    // Can't delete an entry that has any locked (committed / judging) day.
    for (const id of deletedIds) {
      const locked = lockedFor(curById.get(id));
      if (locked.length > 0) {
        return bad(
          `No se puede eliminar una participación ya comprometida o en calificación (${locked.join(", ")}). ` +
            `Contacte al organizador.`,
          409
        );
      }
    }
    const { error } = await supabaseAdmin
      .from("event_entries")
      .delete()
      .in("id", deletedIds)
      .in("submission_id", allowedSubIds);
    if (error) return bad("Error al eliminar: " + error.message);
  }

  // ---- Updates ----
  const updated = Array.isArray(body.updatedEntries) ? body.updatedEntries : [];
  for (let i = 0; i < updated.length; i++) {
    const e = updated[i];
    const err = validateEntry(e, i + 1);
    if (err) return bad(err);
    const rider = await resolveRider(e);
    if ("error" in rider) return bad(`Participación ${i + 1}: ${rider.error}`);
    const horse = await resolveHorse(e);
    if ("error" in horse) return bad(`Participación ${i + 1}: ${horse.error}`);

    // Lock guard: if this entry has any frozen day, the locked start can't be
    // altered. The club may still adjust the OPEN days (add/remove), but the
    // rider, horse, height, section and the locked days themselves are fixed.
    const cur = curById.get(e.id);
    const locked = lockedFor(cur);
    if (locked.length > 0 && cur) {
      const newDays = e.days;
      const sameStart =
        rider.id === cur.rider_id &&
        horse.id === cur.horse_id &&
        e.height === cur.height &&
        e.section === cur.section;
      if (!sameStart) {
        return bad(
          `No se puede cambiar el jinete, caballo, altura o sección de una participación ya ` +
            `comprometida o en calificación (${locked.join(", ")}). Contacte al organizador.`,
          409
        );
      }
      const keepsLocked = locked.every((d) => newDays.includes(d));
      const addedLocked = newDays
        .filter((d) => !(cur.days ?? []).includes(d))
        .filter((d) => lockedDays(dayState, classStatus, e.height, [d]).length > 0);
      if (!keepsLocked) {
        return bad(`No se puede quitar el día ${locked.join(", ")}: ya está comprometido o en calificación.`, 409);
      }
      if (addedLocked.length > 0) {
        return bad(`No se puede agregar a un día ya comprometido o en calificación (${addedLocked.join(", ")}).`, 409);
      }
    }

    const { error } = await supabaseAdmin
      .from("event_entries")
      .update({
        rider_id: rider.id,
        horse_id: horse.id,
        rider_name: rider.name,
        horse_name: horse.name,
        height: e.height,
        section: e.section,
        days: uniqueDays(e.days),
        circuit: config.fields.circuit ? !!e.circuit : false,
        discount: config.fields.discount ? !!e.discount : false,
        nomination: config.fields.nomination ? !!e.nomination : false,
      })
      .eq("id", e.id)
      .in("submission_id", allowedSubIds);
    if (error) return bad("Error al actualizar: " + error.message);
    if (cur) {
      const split = await splitEntryByDay(e.id, cur.days ?? []);
      if (!split.ok) return bad(split.message);
    }
  }

  // ---- Adds (attached to the most recent matching submission) ----
  const added = Array.isArray(body.addedEntries) ? body.addedEntries : [];
  if (added.length > 0) {
    const rows = [];
    for (let i = 0; i < added.length; i++) {
      const e = added[i];
      const err = validateEntry(e, i + 1);
      if (err) return bad(err);
      const addLocked = lockedDays(dayState, classStatus, e.height, e.days);
      if (addLocked.length > 0) {
        return bad(
          `No se puede agregar a un día ya comprometido o en calificación (${addLocked.join(", ")}). ` +
            `Use el formulario de extemporáneos.`,
          409
        );
      }
      const rider = await resolveRider(e);
      if ("error" in rider) return bad(`Nueva participación ${i + 1}: ${rider.error}`);
      const horse = await resolveHorse(e);
      if ("error" in horse) return bad(`Nueva participación ${i + 1}: ${horse.error}`);
      rows.push(...uniqueDays(e.days).map((d) => ({
        submission_id: targetSubmissionId,
        event_id: event.id,
        club_id: clubId,
        rider_id: rider.id,
        horse_id: horse.id,
        rider_name: rider.name,
        horse_name: horse.name,
        height: e.height,
        section: e.section,
        days: [d],
        circuit: config.fields.circuit ? !!e.circuit : false,
        discount: config.fields.discount ? !!e.discount : false,
        nomination: config.fields.nomination ? !!e.nomination : false,
      })));
    }
    const { error } = await supabaseAdmin.from("event_entries").insert(rows);
    if (error) return bad("Error al agregar: " + error.message);
  }

  after(() => linkCatalogSafe(event.id));
  return Response.json({
    ok: true,
    deleted: deletedIds.length,
    updated: updated.length,
    added: added.length,
  });
}
