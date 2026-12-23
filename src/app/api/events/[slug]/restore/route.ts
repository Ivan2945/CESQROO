import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildClassStatusMap, lockedDays, type DayStateMap } from "@/lib/events/locks";
import { restoreEntry } from "@/lib/events/restoreEntry";

export const dynamic = "force-dynamic";

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

type Row = { id: string; submission_id: string; height: string; days: string[] | null; status: string | null };

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await req.json().catch(() => null)) as { clubId?: string; email?: string; entryId?: string } | null;
  const clubId = (body?.clubId || "").trim();
  const email = (body?.email || "").trim().toLowerCase();
  const entryId = (body?.entryId || "").trim();
  if (!clubId || !email || !entryId) return bad("Solicitud inválida.");

  const { data: event } = await supabaseAdmin.from("events").select("id, day_state").eq("slug", slug).single();
  if (!event) return bad("Evento no encontrado.", 404);

  const [{ data: subs, error: subsErr }, { data: all, error: allErr }, { data: setups, error: setupsErr }] = await Promise.all([
    supabaseAdmin.from("event_submissions").select("id, email").eq("event_id", event.id).eq("club_id", clubId),
    supabaseAdmin
      .from("event_entries")
      .select("id, submission_id, height, days, status")
      .eq("event_id", event.id)
      .eq("id", entryId),
    supabaseAdmin.from("event_class_setup").select("height, day, status").eq("event_id", event.id),
  ]);
  const readErr = subsErr ?? allErr ?? setupsErr;
  if (readErr) return bad("No se pudo restaurar: " + readErr.message, 500);

  const owned = new Set((subs ?? []).filter((s) => (s.email || "").trim().toLowerCase() === email).map((s) => s.id));
  const rows = (all ?? []) as Row[];
  const entry = rows.find((r) => r.id === entryId && owned.has(r.submission_id));
  if (!entry) return bad("No se encontró esa participación para su club.", 404);
  if (entry.status !== "cancelled") return Response.json({ ok: true });

  const days = Array.isArray(entry.days) ? entry.days : [];
  const locked = lockedDays((event.day_state ?? {}) as DayStateMap, buildClassStatusMap(setups), entry.height, days);
  if (locked.length > 0) {
    return bad(`No se puede restaurar: las listas de ${locked.join(", ")} ya están cerradas. Contacte al organizador.`, 409);
  }

  const restored = await restoreEntry(event.id, entry.id, { lateAsExtemp: false });
  if (!restored.ok) return bad(restored.message, restored.status);
  return Response.json({ ok: true });
}
