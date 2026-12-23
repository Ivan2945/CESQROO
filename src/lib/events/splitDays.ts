import { supabaseAdmin } from "@/lib/supabase/admin";

export const uniqueDays = (days: string[]) => [...new Set(days)];

type SplitResult = { ok: true; created: number } | { ok: false; message: string };

export async function splitEntryByDay(entryId: string, previousDays: string[] = []): Promise<SplitResult> {
  const { data: e, error: readErr } = await supabaseAdmin
    .from("event_entries")
    .select("id, event_id, submission_id, club_id, rider_id, horse_id, rider_name, horse_name, height, section, days, circuit, discount, nomination, status, is_extemp")
    .eq("id", entryId)
    .single();
  if (readErr || !e) return { ok: false, message: "No se pudo separar por día: " + (readErr?.message ?? "participación no encontrada.") };

  const original: string[] = Array.isArray(e.days) ? e.days : [];
  const days = uniqueDays(original);
  if (original.length < 2) return { ok: true, created: 0 };

  const keep = days.find((d) => previousDays.includes(d)) ?? days[0];
  let remaining = days;
  let created = 0;

  for (const day of days.filter((d) => d !== keep)) {
    const { data: clone, error: insErr } = await supabaseAdmin
      .from("event_entries")
      .insert({
        submission_id: e.submission_id,
        event_id: e.event_id,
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
        status: e.status ?? "active",
        is_extemp: e.is_extemp ?? false,
      })
      .select("id")
      .single();
    if (insErr || !clone) return { ok: false, message: "No se pudo separar por día: " + (insErr?.message ?? "") };

    const next = remaining.filter((d) => d !== day);
    const { error: trimErr } = await supabaseAdmin.from("event_entries").update({ days: next }).eq("id", e.id);
    if (trimErr) {
      await supabaseAdmin.from("event_entries").delete().eq("id", clone.id);
      return { ok: false, message: "No se pudo separar por día: " + trimErr.message };
    }

    const { error: resErr } = await supabaseAdmin
      .from("event_results")
      .update({ entry_id: clone.id })
      .eq("event_id", e.event_id)
      .eq("entry_id", e.id)
      .eq("day", day);
    if (resErr) {
      await supabaseAdmin.from("event_entries").update({ days: remaining }).eq("id", e.id);
      await supabaseAdmin.from("event_entries").delete().eq("id", clone.id);
      return { ok: false, message: "No se pudieron mover los resultados: " + resErr.message };
    }
    remaining = next;
    created += 1;

    const { data: setups, error: setupErr } = await supabaseAdmin
      .from("event_class_setup")
      .select("id, start_order")
      .eq("event_id", e.event_id)
      .eq("day", day);
    if (setupErr) return { ok: false, message: "No se pudo actualizar el orden de salida: " + setupErr.message };
    for (const setup of setups ?? []) {
      const order = setup.start_order as { entry_id: string; no: number | string }[] | null;
      if (!order?.some((o) => o.entry_id === e.id)) continue;
      const start_order = order.map((o) => (o.entry_id === e.id ? { ...o, entry_id: clone.id } : o));
      const { error: orderErr } = await supabaseAdmin.from("event_class_setup").update({ start_order }).eq("id", setup.id);
      if (orderErr) return { ok: false, message: "No se pudo actualizar el orden de salida: " + orderErr.message };
    }
  }

  if (original.length !== days.length && created === 0) {
    const { error } = await supabaseAdmin.from("event_entries").update({ days: [keep] }).eq("id", e.id);
    if (error) return { ok: false, message: error.message };
  }
  return { ok: true, created };
}
