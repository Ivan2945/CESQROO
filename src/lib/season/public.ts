import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { getSeriesStandings } from "@/lib/events/standingsData";
import { PARTICIPATION_LABEL } from "@/lib/scoring/standings";
import { eventPath } from "@/lib/events/slug";
import { circuitHost } from "@/lib/apps/hosts";
import { FIRST_PUBLIC_YEAR } from "./calendar";
import { loadSeason, today, type SeasonShow } from "./data";

export const PUBLIC_SEASON_TAG = "season-public";

export type PublicShow = {
  id: string;
  code: string | null;
  name: string;
  host: string;
  start: string;
  end: string;
  state: "finished" | "live" | "upcoming";
  url: string | null;
};

export type PublicRow = {
  key: string;
  place: number | null;
  rider: string;
  horse: string;
  club: string;
  byShow: (number | null)[];
  attended: number;
  points: number;
};

export type PublicTable = { height: string; section: string; participation: boolean; byRider: boolean; rows: PublicRow[] };

export type PublicSeason = {
  year: number;
  published: boolean;
  shows: PublicShow[];
  counted: { id: string; code: string }[];
  tables: PublicTable[];
};

async function allClassesFinished(eventId: string): Promise<boolean> {
  const [entries, { data: setups }] = await Promise.all([
    fetchAllRows<{ height: string; days: string[] | null; status: string | null }>((from, to) =>
      supabaseAdmin.from("event_entries").select("height, days, status").eq("event_id", eventId).order("id").range(from, to)
    ),
    supabaseAdmin.from("event_class_setup").select("height, day, status").eq("event_id", eventId),
  ]);
  const finished = new Set((setups ?? []).filter((s) => s.status === "finished").map((s) => `${s.height}|${s.day}`));
  const classes = new Set(
    entries.filter((e) => (e.status ?? "active") !== "cancelled").flatMap((e) => (e.days ?? []).map((d) => `${e.height}|${d}`))
  );
  return classes.size > 0 && [...classes].every((c) => finished.has(c));
}

async function isFinal(show: SeasonShow): Promise<boolean> {
  return show.done || (show.hasResults && (await allClassesFinished(show.id)));
}

async function buildPublicSeason(subdomain: string, year: number): Promise<PublicSeason | null> {
  if (year < FIRST_PUBLIC_YEAR) return null;
  const { data: series } = await supabaseAdmin.from("series").select("id").eq("subdomain", subdomain).maybeSingle();
  if (!series) return null;
  const season = await loadSeason(series.id as string, year);
  if (!season || season.year !== year) return { year, published: false, shows: [], counted: [], tables: [] };

  const now = today();
  const finals = await Promise.all(season.shows.map(isFinal));
  let number = 0;
  const shows = season.shows.map((s, i): PublicShow & { final: boolean; scores: boolean } => {
    const live = !finals[i] && s.start <= now && now <= s.end;
    return {
      id: s.id,
      code: s.scores ? `C${(number += 1)}` : null,
      name: s.name,
      host: s.host,
      start: s.start,
      end: s.end,
      state: finals[i] || s.end < now ? "finished" : live ? "live" : "upcoming",
      url: s.hasResults || live ? `https://${circuitHost(subdomain)}${eventPath(s.slug, "resultados")}` : null,
      final: finals[i],
      scores: s.scores,
    };
  });
  const counted = shows.filter((s) => s.final && s.scores).map((s) => ({ id: s.id, code: s.code ?? "" }));
  const listed = shows.map((s): PublicShow => ({ id: s.id, code: s.code, name: s.name, host: s.host, start: s.start, end: s.end, state: s.state, url: s.url }));
  if (!season.settings.published || !counted.length) return { year, published: false, shows: listed, counted: [], tables: [] };

  const standings = await getSeriesStandings(season.seriesId, counted.map((s) => s.id));
  const orderOf = (h: string) => {
    const i = season.heightOrder.indexOf(h);
    return i < 0 ? 999 : i;
  };
  const tables = standings.championships
    .map((c): PublicTable => {
      const participation = c.section === PARTICIPATION_LABEL;
      return {
        height: c.height,
        section: c.section,
        participation,
        byRider: c.entity === "rider",
        rows: c.rows
          .filter((r) => r.points > 0)
          .map((r) => ({
            key: r.key,
            place: participation ? null : r.place,
            rider: r.rider ?? "—",
            horse: r.horse ?? "",
            club: r.club ?? "",
            byShow: counted.map((s) =>
              r.attended.includes(s.id)
                ? r.breakdown.filter((b) => b.eventId === s.id && b.counted).reduce((n, b) => n + b.points, 0)
                : null
            ),
            attended: r.attended.length,
            points: r.points,
          })),
      };
    })
    .filter((t) => t.rows.length > 0)
    .sort((a, b) => orderOf(a.height) - orderOf(b.height));
  return { year, published: standings.enabled && tables.length > 0, shows: listed, counted, tables };
}

export const getPublicSeason = unstable_cache(buildPublicSeason, ["season-public"], { revalidate: 120, tags: [PUBLIC_SEASON_TAG] });
