import { supabaseAdmin } from "@/lib/supabase/admin";
import { mixedSectionNames, normalizeConfig } from "@/lib/events/config";
import { newDuplicates, type DupEntry } from "@/lib/events/duplicates";
import { placeInStartOrder, type StartItem } from "@/lib/events/startOrder";

type RestorableEntry = DupEntry & { id: string; status: string | null; is_extemp: boolean | null };
type RestoreResult = { ok: true } | { ok: false; status: number; message: string };

const failed = (message: string, status = 500): RestoreResult => ({ ok: false, status, message });

export async function restoreEntry(
  eventId: string,
  entryId: string,
  opts: { lateAsExtemp: boolean }
): Promise<RestoreResult> {
  const [{ data: event, error: eventErr }, { data: all, error: allErr }, { data: setups, error: setupsErr }] = await Promise.all([
    supabaseAdmin.from("events").select("config").eq("id", eventId).single(),
    supabaseAdmin
      .from("event_entries")
      .select("id, rider_id, horse_id, rider_name, horse_name, height, section, days, status, is_extemp")
      .eq("event_id", eventId),
    supabaseAdmin.from("event_class_setup").select("id, height, day, start_order").eq("event_id", eventId),
  ]);
  const readErr = eventErr ?? allErr ?? setupsErr;
  if (readErr || !event) return failed("No se pudo restaurar: " + (readErr?.message ?? "evento no encontrado."));

  const rows = (all ?? []) as RestorableEntry[];
  const entry = rows.find((r) => r.id === entryId);
  if (!entry) return failed("Participación no encontrada.", 404);
  if (entry.status !== "cancelled") return { ok: true };
  const days = Array.isArray(entry.days) ? entry.days : [];

  const active = rows.filter((r) => (r.status ?? "active") !== "cancelled");
  const duplicates = newDuplicates(active, [{ next: entry, previous: null }]);
  if (duplicates.length > 0) {
    return failed(
      `No se puede restaurar: ${entry.rider_name} / ${entry.horse_name} ya tiene otra participación activa en ${entry.height} ${entry.section} (${duplicates.map((d) => d.day).join(", ")}).`,
      409
    );
  }

  const config = normalizeConfig(event.config);
  const sectionOf = new Map(rows.map((r) => [r.id, r.section]));
  let addedLate = false;
  const orders: { id: string; before: StartItem[]; after: StartItem[] }[] = [];
  for (const setup of setups ?? []) {
    const before = (setup.start_order as StartItem[] | null) ?? [];
    if (setup.height !== entry.height || !days.includes(setup.day) || before.length === 0) continue;
    if (before.some((o) => o.entry_id === entry.id)) {
      const after = before.map((o) => (o.entry_id === entry.id ? { entry_id: o.entry_id, no: o.no } : o));
      orders.push({ id: setup.id, before, after });
      continue;
    }
    addedLate = true;
    const after = placeInStartOrder(before, entry, {
      endSections: config.extempSections,
      mixedSections: mixedSectionNames(config, entry.height),
      sectionOf,
    });
    orders.push({ id: setup.id, before, after });
  }

  const { error: npErr } = await supabaseAdmin
    .from("event_results")
    .delete()
    .eq("event_id", eventId)
    .eq("entry_id", entry.id)
    .eq("r1_status", "NP");
  if (npErr) return failed("No se pudo restaurar: " + npErr.message);

  const { error } = await supabaseAdmin
    .from("event_entries")
    .update({ status: "active", ...(opts.lateAsExtemp && addedLate ? { is_extemp: true } : {}) })
    .eq("id", entry.id);
  if (error) return failed("No se pudo restaurar: " + error.message);

  const saved: typeof orders = [];
  for (const order of orders) {
    const { error: orderErr } = await supabaseAdmin.from("event_class_setup").update({ start_order: order.after }).eq("id", order.id);
    if (orderErr) {
      for (const s of saved) await supabaseAdmin.from("event_class_setup").update({ start_order: s.before }).eq("id", s.id);
      await supabaseAdmin.from("event_entries").update({ status: "cancelled", is_extemp: entry.is_extemp }).eq("id", entry.id);
      return failed("No se pudo restaurar: " + orderErr.message);
    }
    saved.push(order);
  }
  return { ok: true };
}
