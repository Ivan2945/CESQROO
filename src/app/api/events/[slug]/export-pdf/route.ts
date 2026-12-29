import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManageEventSlug } from "@/lib/auth/eventAccess";
import { normalizeConfig, activeHeightsForDay, startNumberForDay, mixedSectionOrderByHeight } from "@/lib/events/config";
import { buildClassesOrdered, type ExportEntry, type Variant } from "@/lib/events/exportWorkbook";
import { buildDayPdf, buildDetailedResultsPdf, buildMasterListPdf } from "@/lib/events/exportPdf";
import { computeDayResults, type DayResultClass } from "@/lib/events/dayResults";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeFilename(s: string) {
  return s.replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim() || "export";
}

const LIST_LABEL: Record<string, string> = {
  results: "Resultados",
  steward: "Stewarding",
  publico: "Publico",
  publico_continuo: "Publico (continuo)",
  master: "Master List",
  impresion: "Impresion",
};

// POST /api/events/[slug]/export-pdf  { day, heightOrder, list }  (admin only)
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(await canManageEventSlug(slug))) {
    return Response.json({ error: "Solo un administrador del evento puede exportar." }, { status: 403 });
  }

  let body: { day?: string; days?: string[]; list?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const day = (body.day || "").trim();
  const list = (body.list || "results").trim();
  if (!day) return Response.json({ error: "Seleccione un día." }, { status: 400 });

  const variant: Variant = list === "results" ? "results" : list === "steward" ? "steward" : "impresion";
  const pageBreaks = list !== "publico_continuo"; // continuo = no page breaks (saves paper)

  const { data: event } = await supabaseAdmin
    .from("events")
    .select("id, name, config, saturday_date, sunday_date, pdf_logo, day_state")
    .eq("slug", slug)
    .single();
  if (!event) return Response.json({ error: "Evento no encontrado." }, { status: 404 });
  const config = normalizeConfig(event.config);

  // Header date line, e.g. "13 - 14 de Junio de 2026".
  const part = (d: string) => {
    const dt = new Date(d + "T00:00:00");
    const month = dt.toLocaleDateString("es-MX", { month: "long" });
    return { day: dt.getDate(), month: month.charAt(0).toUpperCase() + month.slice(1), year: dt.getFullYear() };
  };
  const datesText = (() => {
    const sat = event.saturday_date as string | null;
    const sun = event.sunday_date as string | null;
    try {
      if (sat && sun) {
        const a = part(sat);
        const b = part(sun);
        if (a.month === b.month && a.year === b.year) return `${a.day} - ${b.day} de ${a.month} de ${a.year}`;
        if (a.year === b.year) return `${a.day} de ${a.month} - ${b.day} de ${b.month} de ${a.year}`;
        return `${a.day} de ${a.month} de ${a.year} - ${b.day} de ${b.month} de ${b.year}`;
      }
      const one = sat || sun;
      if (!one) return "";
      const a = part(one);
      return `${a.day} de ${a.month} de ${a.year}`;
    } catch {
      return "";
    }
  })();

  if (list === "detalle") {
    const requested = (Array.isArray(body.days) && body.days.length ? body.days : [day]).map(String);
    const perDay: { day: string; classes: DayResultClass[] }[] = [];
    for (const d of config.days.filter((x) => requested.includes(x))) {
      const { classes } = await computeDayResults(event, d);
      if (classes.length) perDay.push({ day: d, classes });
    }
    if (perDay.length === 0) return Response.json({ error: "Aún no hay resultados para exportar." }, { status: 404 });
    const pdf = await buildDetailedResultsPdf({
      eventName: event.name,
      days: perDay,
      title: config.header.title || event.name,
      subtitle: config.header.subtitle || "",
      datesText,
      logo: event.pdf_logo ?? null,
    });
    const span = requested.length > 1 ? "Fin de semana" : day;
    const name = `${safeFilename(event.name)} - ${safeFilename(span)} - Resultados con tiempos y faltas.pdf`;
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` },
    });
  }

  const { data: subs } = await supabaseAdmin
    .from("event_submissions")
    .select("id, club_name")
    .eq("event_id", event.id);
  const clubBySub = new Map((subs ?? []).map((s) => [s.id, s.club_name as string]));

  const { data: rows } = await supabaseAdmin
    .from("event_entries")
    .select("id, submission_id, rider_id, horse_id, rider_name, horse_name, height, section, days, status")
    .eq("event_id", event.id);

  const entries: ExportEntry[] = (rows ?? [])
    .filter((r) => (r.status ?? "active") !== "cancelled" && Array.isArray(r.days) && (r.days as string[]).includes(day))
    .map((r) => ({
      club: (clubBySub.get(r.submission_id) ?? "—").toUpperCase(),
      rider: (r.rider_name ?? "").toUpperCase(),
      horse: (r.horse_name ?? "").toUpperCase(),
      height: r.height,
      section: r.section,
      riderKey: r.rider_id ?? r.rider_name,
      horseKey: r.horse_id ?? r.horse_name,
      entryId: r.id,
    }));

  // Committed running order per height (idempotent re-export, not a fresh draw).
  const { data: setupRows } = await supabaseAdmin
    .from("event_class_setup").select("height, start_order").eq("event_id", event.id).eq("day", day);
  const orderByHeight = new Map<string, { entryId: string; no: number | string }[]>(
    (setupRows ?? [])
      .filter((s) => Array.isArray(s.start_order) && s.start_order.length)
      .map((s) => [s.height, (s.start_order as { entry_id: string; no: number | string }[]).map((o) => ({ entryId: o.entry_id, no: o.no }))])
  );

  // Class order comes only from the event config (single source of truth); the
  // only pruebas printed/numbered are those active that day.
  const finalOrder = activeHeightsForDay(config, null, day);
  const activeSet = new Set(finalOrder);
  const dayEntries = entries.filter((e) => activeSet.has(e.height));
  const startNumber = startNumberForDay(config, null, day);

  const classes = buildClassesOrdered(dayEntries, finalOrder, startNumber, orderByHeight, false, mixedSectionOrderByHeight(config));
  const label = LIST_LABEL[list] ?? "Lista";
  const header = {
    title: config.header.title || event.name,
    subtitle: config.header.subtitle || "",
    datesText,
    listLabel: label,
    logo: event.pdf_logo ?? null,
  };
  const pdf =
    list === "master"
      ? await buildMasterListPdf({ eventName: event.name, day, classes, ...header })
      : await buildDayPdf({ eventName: event.name, day, classes, variant, pageBreaks, ...header });
  const filename = `${safeFilename(event.name)} - ${safeFilename(day)} - ${label}.pdf`;

  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
