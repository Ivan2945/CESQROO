import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { eventPath } from "@/lib/events/slug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ev = { slug: string; saturday_date: string | null; sunday_date: string | null };
const startOf = (e: Ev) => e.saturday_date || e.sunday_date || null;
const endOf = (e: Ev) => e.sunday_date || e.saturday_date || null;

// Stable link for the website's "En Vivo" menu item.
// Sends visitors to the live results of: the show running today, else the next
// upcoming show, else the most recent finished show. Scoped to a circuit
// (series) by its subdomain: ?circuito=<subdomain>, or the lacompe.digital
// subdomain the request came in on, defaulting to CESQROO.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase().split(":")[0];
  const publicDomain = (process.env.PUBLIC_BASE_DOMAIN || "lacompe.digital").toLowerCase();
  const hostSub = host.endsWith("." + publicDomain) ? host.slice(0, -(publicDomain.length + 1)) : "";
  const sub = (url.searchParams.get("circuito") || (hostSub && hostSub !== "app" ? hostSub : "") || "cesqroo").toLowerCase();

  const { data: series } = await supabaseAdmin.from("series").select("id").eq("subdomain", sub).maybeSingle();

  let query = supabaseAdmin.from("events").select("slug, saturday_date, sunday_date");
  if (series?.id) query = query.eq("series_id", series.id);
  const { data } = await query;
  const events = ((data as Ev[] | null) ?? []).filter((e) => e.slug && startOf(e));

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Cancun" }).format(new Date());

  const current = events.find((e) => startOf(e)! <= today && endOf(e)! >= today);
  const next = events
    .filter((e) => startOf(e)! > today)
    .sort((a, b) => startOf(a)!.localeCompare(startOf(b)!))[0];
  const last = events
    .filter((e) => endOf(e)! < today)
    .sort((a, b) => endOf(b)!.localeCompare(endOf(a)!))[0];

  const target = current ?? next ?? last;
  const dest = target ? eventPath(target.slug, "resultados") : "/inscripciones";

  const res = NextResponse.redirect(new URL(dest, url.origin), 307);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
