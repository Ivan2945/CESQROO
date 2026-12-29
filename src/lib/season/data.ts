import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import { normalizeConfig, TEMPLATE_CONFIG } from "@/lib/events/config";
import { eventsInSeason, settingsForYear, toSeasonEvent, type SeasonCalendar, type SeasonEvent, type SeasonSettings } from "./calendar";
import { computeSeasonStats, type SeasonEntry, type SeasonNoShow, type SeasonStats } from "./stats";

export type SeasonShow = SeasonEvent & { scores: boolean; hasResults: boolean; done: boolean };

export type Season = {
  seriesId: string;
  seriesName: string;
  heightOrder: string[];
  year: number;
  years: number[];
  settings: SeasonSettings;
  configured: boolean;
  shows: SeasonShow[];
  earlierEventIds: string[];
};

type EventRow = {
  id: string;
  name: string;
  slug: string;
  saturday_date: string | null;
  sunday_date: string | null;
  created_at: string;
  config: unknown;
};

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Cancun" }).format(new Date());

export async function seasonCalendarOf(seriesId: string): Promise<SeasonCalendar> {
  const { data, error } = await supabaseAdmin.from("series").select("season_calendar").eq("id", seriesId).maybeSingle();
  return error || !data ? {} : ((data.season_calendar as SeasonCalendar | null) ?? {});
}

async function eventHasResults(eventId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("event_results").select("entry_id").eq("event_id", eventId).limit(1);
  return !!data?.length;
}

export async function loadSeason(seriesId: string, wantedYear?: number): Promise<Season | null> {
  const [{ data: series }, calendar, { data: rows }] = await Promise.all([
    supabaseAdmin.from("series").select("id, name, default_config").eq("id", seriesId).maybeSingle(),
    seasonCalendarOf(seriesId),
    supabaseAdmin.from("events").select("id, name, slug, saturday_date, sunday_date, created_at, config").eq("series_id", seriesId),
  ]);
  if (!series) return null;

  const events = ((rows ?? []) as EventRow[]).map((e) => ({
    ...toSeasonEvent(e),
    scores: (e.config as { standings?: { season?: { enabled?: boolean } } } | null)?.standings?.season?.enabled !== false,
  }));
  const now = today();
  const thisYear = Number(now.slice(0, 4));
  const years = [...new Set([thisYear, thisYear + 1, ...events.map((e) => Number(e.start.slice(0, 4))), ...Object.keys(calendar).map(Number)])]
    .filter((y) => y > 2000)
    .sort((a, b) => b - a);
  const year = wantedYear && years.includes(wantedYear) ? wantedYear : thisYear;
  const settings = settingsForYear(calendar, year);
  const inSeason = eventsInSeason(events, settings);
  const flags = await Promise.all(inSeason.map((e) => (e.start <= now ? eventHasResults(e.id) : Promise.resolve(false))));

  return {
    seriesId,
    seriesName: series.name as string,
    heightOrder: normalizeConfig(series.default_config ?? TEMPLATE_CONFIG).heights,
    year,
    years,
    settings,
    configured: !!settings.shows,
    shows: inSeason.map((e, i) => ({ ...e, hasResults: flags[i], done: flags[i] && e.end < now })),
    earlierEventIds: events.filter((e) => e.start < settings.starts_on).map((e) => e.id),
  };
}

export async function loadSeasonStats(season: Season, shows: SeasonShow[]): Promise<SeasonStats> {
  const ids = [...season.earlierEventIds, ...shows.map((s) => s.id)];
  if (!ids.length) return computeSeasonStats([], new Set(), [], [], season.heightOrder, new Map());
  const [entries, noShows, clubs] = await Promise.all([
    fetchAllRows<SeasonEntry>((from, to) =>
      supabaseAdmin
        .from("event_entries")
        .select("id, event_id, club_id, rider_id, rider_name, horse_id, horse_name, height, days, status")
        .in("event_id", ids)
        .order("id")
        .range(from, to)
    ),
    fetchAllRows<SeasonNoShow>((from, to) =>
      supabaseAdmin
        .from("event_results")
        .select("entry_id, height, day")
        .in("event_id", ids)
        .eq("r1_status", "NP")
        .order("entry_id")
        .order("height")
        .order("day")
        .range(from, to)
    ),
    fetchAllRows<{ id: string; name: string }>((from, to) =>
      supabaseAdmin.from("show_clubs").select("id, name").order("id").range(from, to)
    ),
  ]);
  return computeSeasonStats(
    shows,
    new Set(season.earlierEventIds),
    entries,
    noShows,
    season.heightOrder,
    new Map(clubs.map((c) => [c.id, c.name]))
  );
}
