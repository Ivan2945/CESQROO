import { showRoster } from "@/lib/catalog/roster";
import { eventCogginsContextBySlug } from "@/lib/coggins/eventCheck";
import { buildClassStatusMap, lockedDays } from "@/lib/events/locks";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { LookupPayload } from "@/lib/types/events";

export const dynamic = "force-dynamic";

// POST /api/events/[slug]/lookup  { clubId, email }
// Returns the club's submissions+entries for this event IF the email matches
// one of their submissions. Email acts as a lightweight access gate.
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let body: LookupPayload;
  try {
    body = (await req.json()) as LookupPayload;
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const clubId = (body.clubId || "").trim();
  const email = (body.email || "").trim().toLowerCase();
  if (!clubId || !email) return Response.json({ error: "Seleccione su club e ingrese su correo." }, { status: 400 });

  const { data: event } = await supabaseAdmin.from("events").select("id, day_state").eq("slug", slug).single();
  if (!event) return Response.json({ error: "Evento no encontrado." }, { status: 404 });

  // Days whose draw is committed/closed — the editor locks those entries' core
  // fields and the committed-day checkboxes for non-admins.
  const dayState = (event.day_state ?? {}) as Record<string, { committed?: boolean }>;
  const committedDays = Object.keys(dayState).filter((d) => dayState[d]?.committed);

  const { data: subs } = await supabaseAdmin
    .from("event_submissions")
    .select("id, club_name, email, created_at")
    .eq("event_id", event.id)
    .eq("club_id", clubId)
    .order("created_at", { ascending: false });

  const matched = (subs ?? []).filter((s) => (s.email || "").trim().toLowerCase() === email);
  if (matched.length === 0) {
    return Response.json(
      { error: "No encontramos inscripciones con ese club y correo." },
      { status: 404 }
    );
  }

  const subIds = matched.map((s) => s.id);
  const { data: entries } = await supabaseAdmin
    .from("event_entries")
    .select("id, submission_id, rider_id, horse_id, rider_name, horse_name, height, section, days, circuit, discount, nomination, status")
    .in("submission_id", subIds)
    .order("created_at", { ascending: true });

  const { data: setups } = await supabaseAdmin
    .from("event_class_setup").select("height, day, status").eq("event_id", event.id);
  const classStatus = buildClassStatusMap(setups);

  // All show riders/horses so edits can pick/reuse any of them.
  const { riders, horses } = await showRoster(await eventCogginsContextBySlug(slug));

  return Response.json({
    clubId,
    clubName: matched[0].club_name,
    submissionId: matched[0].id,
    committedDays,
    entries: (entries ?? []).map((e) => ({
      ...e,
      canRestore: e.status === "cancelled" && lockedDays(dayState, classStatus, e.height, e.days).length === 0,
    })),
    riders,
    horses,
  });
}
