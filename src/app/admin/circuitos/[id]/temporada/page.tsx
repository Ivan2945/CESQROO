import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { getSeriesStandings } from "@/lib/events/standingsData";
import { loadSeason, loadSeasonStats } from "@/lib/season/data";
import { eligibilityContext } from "@/lib/season/eligibility";
import SeasonSummary from "./SeasonSummary";
import SeasonRanking from "./SeasonRanking";
import SeasonSettingsForm from "./SeasonSettingsForm";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "resumen", label: "Resumen" },
  { key: "ranking", label: "Ranking" },
  { key: "config", label: "Configuración" },
] as const;

const select =
  "max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white";

export default async function SeasonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ year?: string; hasta?: string; vista?: string; solo?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const query = await searchParams;
  const season = await loadSeason(id, Number(query.year) || undefined);
  if (!season) notFound();

  const view = VIEWS.find((v) => v.key === query.vista)?.key ?? "resumen";
  const only = query.solo === "1";
  const held = season.shows.filter((s) => s.hasResults);
  const wanted = held.findIndex((s) => s.id === query.hasta);
  const through = wanted >= 0 ? held.slice(0, wanted + 1) : held;
  const last = through[through.length - 1];
  const scoring = season.shows.filter((s) => s.scores);
  const scored = through.filter((s) => s.scores);
  const isEarlier = wanted >= 0 && wanted < held.length - 1;

  const context = eligibilityContext({
    shows: season.settings.shows,
    minPct: season.settings.min_pct,
    finalId: season.settings.final_event_id,
    eventIds: scoring.map((s) => s.id),
    doneIds: scored.filter((s) => s.done).map((s) => s.id),
  });

  const href = (p: { vista?: string; solo?: string }) => {
    const q = new URLSearchParams({ year: String(season.year), vista: p.vista ?? view });
    if (isEarlier && last) q.set("hasta", last.id);
    if ((p.solo ?? (only ? "1" : "")) === "1") q.set("solo", "1");
    return `/admin/circuitos/${id}/temporada?${q}`;
  };

  const stats = view === "resumen" ? await loadSeasonStats(season, through) : null;
  const standings = view === "ranking" ? await getSeriesStandings(id, scored.map((s) => s.id)) : null;
  const link = "font-semibold text-blue-600 dark:text-blue-400";

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <Link href={`/admin/circuitos/${id}`} className="text-sm text-blue-600 dark:text-blue-400">← {season.seriesName}</Link>
        <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">Temporada {season.year}</h2>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={href({ vista: v.key })}
              className={
                "rounded-full px-4 py-1.5 text-sm font-semibold " +
                (v.key === view
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700")
              }
            >
              {v.label}
            </Link>
          ))}
        </nav>
        <form key={`${season.year}|${last?.id ?? ""}|${view}`} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="vista" value={view} />
          {only && <input type="hidden" name="solo" value="1" />}
          <select name="year" defaultValue={season.year} aria-label="Temporada" className={select}>
            {season.years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          {view !== "config" && held.length > 0 && (
            <select name="hasta" defaultValue={last?.id} aria-label="Hasta el concurso" className={select}>
              {held.map((s, i) => <option key={s.id} value={s.id}>Hasta C{i + 1} · {s.name}</option>)}
            </select>
          )}
          <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Ver</button>
        </form>
      </div>

      {view === "config" && (
        <SeasonSettingsForm
          key={season.year}
          seriesId={id}
          year={season.year}
          initial={season.settings}
          events={scoring.map((s) => ({ id: s.id, name: s.name, start: s.start }))}
        />
      )}

      {stats && <SeasonSummary stats={stats} planned={season.settings.shows} />}

      {standings && (
        <>
          {context ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <p>
                Para premiar: <b>{context.required}</b> concursos en la misma categoría y sección, más la final (temporada de {context.regularTotal + 1}).
                {!context.finalDone && last && ` Situación después de ${last.name}.`}
              </p>
              {!context.finalId && (
                <p className="mt-1 text-amber-700 dark:text-amber-300">
                  La final no está marcada. <Link href={href({ vista: "config" })} className={link}>Selecciónela</Link> cuando el evento esté creado.
                </p>
              )}
              <p className="mt-2">
                <Link href={href({ solo: only ? "0" : "1" })} className={link}>
                  {only ? "Mostrar a todos" : context.finalDone ? "Mostrar solo elegibles" : "Mostrar solo quienes siguen en contienda"}
                </Link>
              </p>
            </div>
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Para ver quién puede premiar, indique cuántos concursos tiene la temporada en <Link href={href({ vista: "config" })} className="font-semibold underline">Configuración</Link>.
            </p>
          )}
          <SeasonRanking data={standings} shows={scored.map((s) => ({ id: s.id, name: s.name }))} context={context} year={season.year} onlyContenders={only} heightOrder={season.heightOrder} />
        </>
      )}
    </div>
  );
}
