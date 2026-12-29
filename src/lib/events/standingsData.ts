// Server-side bridge: load an event's classes/results from Supabase, attach the
// per-binomio registration flag + a stable binomio key, resolve the series'
// standings rules for a given SCOPE, and run the pure standings engine.
//
//   scope "mini_series" : one event, both days  -> Sunday awards
//   scope "season"      : every event in a series -> season title
//
// A series' standings_config holds shared sections + a rule per scope, e.g.
//   { sections:["Abierta","Especial"], section_fallback:["Libre"],
//     scopes:{ mini_series:{basis:"class",per_day_cap:"first_class"},
//              season:{basis:"registered",per_day_cap:"first_class"} } }

import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeConfig, scopeDays, resolvePointsSectionsByHeight, dayHeightOrder, mixedSectionNames } from "@/lib/events/config";
import { classFormatFromSetup, defaultFormatForHeight, formatHasSecondRound } from "@/lib/scoring/portal";
import { parseFaultShorthand, hasFallMarker } from "@/lib/scoring/faults";
import {
  computeStandings,
  type ClassForStandings,
  type StandingsRule,
  type StandingEntryInput,
  type Championship,
  type PointsEntity,
  type PointsEligibility,
} from "@/lib/scoring/standings";
import { registeredEntryIds } from "@/lib/memberships/eligibility";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import type { Status } from "@/lib/scoring/types";

const num = (v: number | null | undefined) => (v == null ? null : Number(v));

export type Scope = "mini_series" | "season";

export type ScopeRule = {
  enabled?: boolean;
  entity_by_height?: Record<string, PointsEntity>;
  eligibility?: PointsEligibility;
  per_day_cap?: "first_class" | "none";
};
type LegacyScopeRule = ScopeRule & { basis?: string; eligibility?: string };
export type SeriesStandingsConfig = {
  sections?: string[];
  section_fallback?: string[];
  rider_points_heights?: string[];
  scopes?: Partial<Record<Scope, LegacyScopeRule>>;
};

const DEFAULT_SECTIONS = ["Abierta", "Especial"];
const DEFAULT_FALLBACK = ["Libre"];

export function normalizeScopeRule(cfg: SeriesStandingsConfig | null | undefined, scope: Scope): Required<ScopeRule> {
  const s = cfg?.scopes?.[scope];
  const legacyElig: PointsEligibility =
    s?.eligibility === "zero" || s?.eligibility === "exclude" || s?.eligibility === "all"
      ? s.eligibility
      : s?.basis === "registered"
        ? "exclude"
        : s?.eligibility === "circuit"
          ? "zero"
          : "all";
  const entity: Record<string, PointsEntity> = { ...(s?.entity_by_height ?? {}) };
  if (!s?.entity_by_height && scope === "season") for (const h of cfg?.rider_points_heights ?? []) entity[h] = "choice";
  if (scope === "season") entity.Cruces = entity.Cruces ?? "rider";
  return {
    enabled: s?.enabled ?? s != null,
    entity_by_height: entity,
    eligibility: legacyElig,
    per_day_cap: s?.per_day_cap === "none" ? "none" : "first_class",
  };
}

function resolveRule(cfg: SeriesStandingsConfig | null | undefined, scope: Scope): StandingsRule {
  const r = normalizeScopeRule(cfg, scope);
  return {
    eligibility: r.eligibility,
    entity_by_height: r.entity_by_height,
    per_day_cap: r.per_day_cap,
    participation_points: scope === "season",
    sections: cfg?.sections ?? DEFAULT_SECTIONS,
    section_fallback: cfg?.section_fallback ?? DEFAULT_FALLBACK,
  };
}

export type EventScopeOverride = { enabled?: boolean; days?: string[] };
export type EventStandingsCfg = { mini_series?: EventScopeOverride; season?: EventScopeOverride };

function effectiveRule(
  seriesCfg: SeriesStandingsConfig | null,
  eventCfg: EventStandingsCfg | undefined,
  scope: Scope
): { rule: StandingsRule; enabled: boolean } {
  return {
    rule: resolveRule(seriesCfg, scope),
    enabled: eventCfg?.[scope]?.enabled ?? normalizeScopeRule(seriesCfg, scope).enabled,
  };
}

export type BinomioRiders = Record<string, string>;

export type EventStandings = {
  title: string;
  seriesId: string | null;
  binomioRiders: BinomioRiders;
  seriesName: string | null;
  scope: Scope;
  rule: StandingsRule;
  enabled: boolean; // false = this show doesn't award points for this scope
  championships: Championship[];
};

type ResultRow = {
  entry_id: string;
  height: string;
  day: string;
  r1_faults: string | null;
  r1_time: number | null;
  r1_status: string | null;
  r2_faults: string | null;
  r2_time: number | null;
  r2_status: string | null;
};

const hasResult = (r: ResultRow | undefined, format: string): r is ResultRow =>
  !!r && (format === "participation" || r.r1_time != null || (!!r.r1_faults && r.r1_faults !== "") || (!!r.r1_status && r.r1_status !== "OK"));

// series table may not exist pre-migration -> fall back to defaults.
async function resolveSeries(seriesId: string | null | undefined): Promise<{ name: string | null; cfg: SeriesStandingsConfig | null }> {
  if (!seriesId) return { name: null, cfg: null };
  const { data, error } = await supabaseAdmin.from("series").select("name, standings_config").eq("id", seriesId).maybeSingle();
  if (error || !data) return { name: null, cfg: null };
  return { name: data.name as string, cfg: (data.standings_config as SeriesStandingsConfig) ?? null };
}

async function loadClasses(eventIds: string[]): Promise<ClassForStandings[]> {
  if (!eventIds.length) return [];

  const [ent, setups, results] = await Promise.all([
    fetchAllRows((from, to) =>
      supabaseAdmin
        .from("event_entries")
        .select("id, event_id, rider_id, horse_id, rider_name, horse_name, height, section, days, status, club_id")
        .in("event_id", eventIds)
        .order("id")
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabaseAdmin
        .from("event_class_setup")
        .select("event_id, height, day, format, params, start_order")
        .in("event_id", eventIds)
        .order("event_id")
        .order("height")
        .order("day")
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabaseAdmin
        .from("event_results")
        .select("entry_id, event_id, height, day, r1_faults, r1_time, r1_status, r2_faults, r2_time, r2_status")
        .in("event_id", eventIds)
        .order("entry_id")
        .order("height")
        .order("day")
        .range(from, to)
    ),
  ]);

  const { data: evRows } = await supabaseAdmin.from("events").select("id, config, series_id, saturday_date, sunday_date").in("id", eventIds);
  const evConfig = new Map((evRows ?? []).map((e) => [e.id, normalizeConfig(e.config)]));
  const evDate = new Map((evRows ?? []).map((e) => [e.id, (e.saturday_date || e.sunday_date || "") as string]));

  const entries = ent.filter((e) => (e.status ?? "active") !== "cancelled");
  const regRider = new Set<string>();
  const regPair = new Set<string>();
  for (const ev of evRows ?? []) {
    const reg = await registeredEntryIds(ev, entries.filter((e) => e.event_id === ev.id));
    reg.rider.forEach((id) => regRider.add(id));
    reg.pair.forEach((id) => regPair.add(id));
  }

  const clubIds = [...new Set(entries.map((e) => e.club_id).filter(Boolean))] as string[];
  const { data: clubRows } = clubIds.length
    ? await supabaseAdmin.from("show_clubs").select("id, name").in("id", clubIds)
    : { data: [] as { id: string; name: string }[] };
  const clubName = new Map((clubRows ?? []).map((c) => [c.id, c.name]));

  const setupOf = (eid: string, h: string, d: string) => setups.find((s) => s.event_id === eid && s.height === h && s.day === d);
  const resByKey = new Map(results.map((r) => [`${r.entry_id}|${r.height}|${r.day}`, r as ResultRow]));

  const classes: ClassForStandings[] = [];
  for (const eid of eventIds) {
    const cfg = evConfig.get(eid);
    if (!cfg) continue;
    const evEntries = entries.filter((e) => e.event_id === eid);

    for (const day of cfg.days) {
      // Chronological class order within the day: the configured run order for
      // that day (config.classOrderByDay, via dayHeightOrder). Drives the "first
      // class of the day" cap, so it must match the real running order.
      const runOrder = dayHeightOrder(cfg, null, day);
      const heightOrder = (h: string) => {
        const i = runOrder.indexOf(h);
        return i < 0 ? 999 : i;
      };
      for (const height of cfg.heights) {
        const inClass = evEntries.filter((e) => e.height === height && (Array.isArray(e.days) ? e.days : []).includes(day));
        if (!inClass.length) continue;

        const setup = setupOf(eid, height, day);
        const fmtKind = setup?.format || defaultFormatForHeight(height);
        const fmt = classFormatFromSetup(fmtKind, (setup?.params ?? {}) as Record<string, number>, mixedSectionNames(cfg, height));
        const hasR2 = formatHasSecondRound(fmtKind);

        // Running order within the class -> "first horse" tie-break for the cap.
        const startNoOf = new Map<string, number>();
        for (const o of (setup?.start_order ?? []) as { entry_id: string; no: number | string }[]) {
          const n = typeof o.no === "number" ? o.no : parseInt(String(o.no), 10);
          if (!Number.isNaN(n)) startNoOf.set(o.entry_id, n);
        }

        const inputs: StandingEntryInput[] = [];
        for (const e of inClass) {
          const r = resByKey.get(`${e.id}|${height}|${day}`);
          if (!hasResult(r, fmtKind)) continue;
          inputs.push({
            id: e.id,
            section: e.section || "—",
            r1: {
              faults: parseFaultShorthand(r.r1_faults),
              timeSec: r.r1_status === "NP" ? null : num(r.r1_time),
              fell: hasFallMarker(r.r1_faults),
              status: (r.r1_status || "OK") as Status,
            },
            r2: hasR2
              ? { faults: parseFaultShorthand(r.r2_faults), timeSec: num(r.r2_time), fell: hasFallMarker(r.r2_faults), status: (r.r2_status || "OK") as Status }
              : null,
            binomioKey: `${e.rider_id ?? `name:${e.rider_name}`}::${e.horse_id ?? `name:${e.horse_name}`}`,
            riderKey: `${e.rider_id ?? `name:${e.rider_name}`}`,
            startNo: startNoOf.get(e.id),
            registeredRider: regRider.has(e.id),
            registeredPair: regPair.has(e.id),
            rider: e.rider_name,
            horse: e.horse_name,
            club: e.club_id ? clubName.get(e.club_id) || "" : "",
          });
        }
        if (!inputs.length) continue;
        classes.push({ eventId: eid, height, day, date: evDate.get(eid) ?? "", order: heightOrder(height), format: fmt, entries: inputs });
      }
    }
  }
  return classes;
}

export async function getBinomioRiders(seriesId: string): Promise<BinomioRiders> {
  const { data } = await supabaseAdmin.from("standings_binomio_riders").select("rider_id, created_at").eq("series_id", seriesId);
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Cancun" });
  return Object.fromEntries((data ?? []).map((r) => [r.rider_id as string, fmt.format(new Date(r.created_at as string))]));
}

// MINI-SERIES: a single event's two days combined (default), or any scope.
export async function getEventStandings(eventId: string, scope: Scope = "mini_series"): Promise<EventStandings> {
  const { data: event } = await supabaseAdmin.from("events").select("*").eq("id", eventId).single();
  if (!event) throw new Error("Evento no encontrado.");

  const { name: seriesName, cfg } = await resolveSeries((event as { series_id?: string }).series_id);
  const eventCfg = ((event.config ?? {}) as { standings?: EventStandingsCfg }).standings;
  const { rule, enabled } = effectiveRule(cfg, eventCfg, scope);
  const seriesId = ((event as { series_id?: string }).series_id ?? null) as string | null;
  const binomioRiders = seriesId ? await getBinomioRiders(seriesId) : {};
  rule.binomio_from = binomioRiders;
  const normCfg = normalizeConfig(event.config);
  rule.points_sections_by_height = resolvePointsSectionsByHeight(normCfg);
  const allowed = new Set(scopeDays(normCfg, eventCfg?.[scope]));
  const classes = enabled ? (await loadClasses([eventId])).filter((c) => allowed.has(c.day)) : [];
  return { title: event.name as string, seriesId, binomioRiders, seriesName, scope, rule, enabled, championships: enabled ? computeStandings(classes, rule) : [] };
}

// SEASON: every event in a series, under the season rule — excluding events that
// opted out of that scope (event.config.standings[scope].enabled === false).
export async function getSeriesStandings(seriesId: string, eventIds: string[], scope: Scope = "season"): Promise<EventStandings> {
  const { name: seriesName, cfg } = await resolveSeries(seriesId);
  const rule = resolveRule(cfg, scope);
  const binomioRiders = await getBinomioRiders(seriesId);
  rule.binomio_from = binomioRiders;
  const enabled = normalizeScopeRule(cfg, scope).enabled;
  const { data: evs } = eventIds.length
    ? await supabaseAdmin.from("events").select("id, config").eq("series_id", seriesId).in("id", eventIds)
    : { data: [] as { id: string; config: unknown }[] };
  const position = new Map(eventIds.map((id, i) => [id, i]));
  const ordered = [...(evs ?? [])].sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
  const included = ordered.filter(
    (e) => (((e.config ?? {}) as { standings?: EventStandingsCfg }).standings?.[scope]?.enabled ?? true) !== false
  );
  if (included.length)
    rule.points_sections_by_height = Object.assign({}, ...included.map((e) => resolvePointsSectionsByHeight(normalizeConfig(e.config))));
  const includeIds = included.map((e) => e.id);
  const allowedByEvent = new Map(
    included.map((e) => {
      const ecfg = ((e.config ?? {}) as { standings?: EventStandingsCfg }).standings;
      return [e.id, new Set(scopeDays(normalizeConfig(e.config), ecfg?.[scope]))];
    })
  );
  const classes = enabled
    ? (await loadClasses(includeIds)).filter((c) => allowedByEvent.get(c.eventId)?.has(c.day) ?? true)
    : [];
  return { title: seriesName ?? "Serie", seriesId, binomioRiders, seriesName, scope, rule, enabled, championships: enabled ? computeStandings(classes, rule) : [] };
}
