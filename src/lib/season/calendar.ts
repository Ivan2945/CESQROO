export type SeasonSettings = {
  starts_on: string;
  ends_on: string;
  shows: number | null;
  final_event_id: string | null;
  min_pct: number;
  published: boolean;
};

export type SeasonCalendar = Record<string, Partial<SeasonSettings>>;

export type SeasonEvent = {
  id: string;
  name: string;
  slug: string;
  host: string;
  start: string;
  end: string;
};

export const FIRST_PUBLIC_YEAR = 2027;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function settingsForYear(calendar: SeasonCalendar | null | undefined, year: number): SeasonSettings {
  const raw = calendar?.[String(year)] ?? {};
  const pct = Number(raw.min_pct);
  const shows = Number(raw.shows);
  return {
    starts_on: raw.starts_on && ISO.test(raw.starts_on) ? raw.starts_on : `${year}-01-01`,
    ends_on: raw.ends_on && ISO.test(raw.ends_on) ? raw.ends_on : `${year}-12-31`,
    shows: Number.isInteger(shows) && shows > 1 ? shows : null,
    final_event_id: raw.final_event_id || null,
    min_pct: Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct : 50,
    published: year >= FIRST_PUBLIC_YEAR && raw.published === true,
  };
}

export function toSeasonEvent(e: {
  id: string;
  name: string;
  slug: string;
  config: unknown;
  saturday_date: string | null;
  sunday_date: string | null;
  created_at: string;
}): SeasonEvent {
  const start = e.saturday_date || e.sunday_date || e.created_at.slice(0, 10);
  const host = ((e.config as { header?: { subtitle?: string } } | null)?.header?.subtitle ?? "").trim();
  return { id: e.id, name: e.name, slug: e.slug, host, start, end: e.sunday_date || start };
}

export function eventsInSeason<T extends SeasonEvent>(events: T[], s: SeasonSettings): T[] {
  return events
    .filter((e) => e.start >= s.starts_on && e.start <= s.ends_on)
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}
