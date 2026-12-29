import type { EventStandings } from "@/lib/events/standingsData";
import { PARTICIPATION_LABEL } from "@/lib/scoring/standings";
import { rowStatus, withAwardPlaces, type EligibilityContext, type EligibilityStatus } from "@/lib/season/eligibility";
import SwitchBinomioButton from "@/app/admin/events/[id]/standings/SwitchBinomioButton";

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const ROW: Record<EligibilityStatus, string> = {
  eligible: "bg-emerald-50 dark:bg-emerald-950/40",
  awaiting_final: "bg-emerald-50 dark:bg-emerald-950/40",
  possible: "bg-amber-50 dark:bg-amber-950/30",
  out: "text-slate-400 dark:text-slate-500",
};

const BADGE: Record<EligibilityStatus, string> = {
  eligible: "bg-emerald-600 text-white",
  awaiting_final: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200",
  possible: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200",
  out: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
};

const text = (status: EligibilityStatus, missing: number) => {
  if (status === "eligible") return "Elegible";
  if (status === "awaiting_final") return "Falta la final";
  if (status === "possible") return `Le falta${missing === 1 ? "" : "n"} ${missing} + final`;
  return "No elegible";
};

export default function SeasonRanking({
  data,
  shows,
  context,
  year,
  onlyContenders,
  heightOrder,
}: {
  data: EventStandings;
  shows: { id: string; name: string }[];
  context: EligibilityContext | null;
  year: number;
  onlyContenders: boolean;
  heightOrder: string[];
}) {
  if (!data.enabled)
    return <p className="text-slate-500 dark:text-slate-400">Este circuito no tiene activo el campeonato estatal. Se activa en Circuitos → Puntos.</p>;
  if (!data.championships.length) return <p className="text-slate-500 dark:text-slate-400">Aún no hay resultados calificados.</p>;

  const orderOf = (h: string) => {
    const i = heightOrder.indexOf(h);
    return i < 0 ? 999 : i;
  };
  const championships = [...data.championships].sort((a, b) => orderOf(a.height) - orderOf(b.height));

  return (
    <div className="space-y-6">
      {championships.map((c) => {
        const participation = c.section === PARTICIPATION_LABEL;
        const base = c.rows.map((r) => {
          const switched = r.key === r.riderKey && data.binomioRiders[r.riderKey]?.slice(0, 4) === String(year);
          return { ...r, eligibility: context ? rowStatus(context, r.attended, switched) : null };
        });
        const ranked = context
          ? withAwardPlaces(base.map((r) => ({ ...r, eligibility: r.eligibility! })))
          : base.map((r) => ({ ...r, eligibility: null }));
        const contenders = ranked.filter((r) => r.eligibility && r.eligibility.status !== "out").length;
        const rows = context && onlyContenders ? ranked.filter((r) => r.eligibility?.status !== "out") : ranked;
        const showMode = !!data.seriesId && data.rule.entity_by_height[c.height] === "choice";

        return (
          <section key={`${c.height}|${c.section}`} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-baseline gap-2">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{c.height}</h3>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">{c.section}</span>
              {c.entity === "rider" && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">por jinete</span>
              )}
              {context && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {contenders} de {ranked.length} {context.finalDone ? "elegibles" : "en contienda"}
                </span>
              )}
            </div>
            {rows.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Nadie en contienda.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-slate-900 dark:text-slate-100">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      <th className="px-2 py-2">Lugar</th>
                      {context && <th className="px-2 py-2">{participation ? "Premio" : "Premiación"}</th>}
                      <th className="px-2 py-2">Jinete</th>
                      <th className="px-2 py-2">Caballo</th>
                      <th className="px-2 py-2">Club</th>
                      {shows.map((s, i) => (
                        <th key={s.id} className="px-2 py-2 text-right" title={s.name}>{s.id === context?.finalId ? "Final" : `C${i + 1}`}</th>
                      ))}
                      <th className="px-2 py-2 text-right">Puntos</th>
                      {context && <th className="px-2 py-2 text-right">Asist. (mín. {context.required})</th>}
                      {context && <th className="px-2 py-2">Estado</th>}
                      {showMode && <th className="px-2 py-2">Modo</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const e = r.eligibility;
                      const from = data.binomioRiders[r.riderKey];
                      return (
                        <tr key={r.key} className={"border-b border-slate-100 dark:border-slate-800 " + (e ? ROW[e.status] : "")}>
                          <td className="px-2 py-2 tabular-nums">{participation ? "—" : r.place}</td>
                          {context && (
                            <td className="px-2 py-2 font-bold tabular-nums">
                              {!e || e.awardPlace == null ? "—" : participation ? "Diploma" : `${e.awardPlace}º`}
                            </td>
                          )}
                          <td className="px-2 py-2 font-medium uppercase">{r.rider ?? "—"}</td>
                          <td className="px-2 py-2 uppercase">{r.horse ?? "—"}</td>
                          <td className="px-2 py-2">{r.club || "—"}</td>
                          {shows.map((s) => {
                            const here = r.breakdown.filter((b) => b.eventId === s.id);
                            const sum = here.filter((b) => b.counted).reduce((n, b) => n + b.points, 0);
                            const rode = r.attended.includes(s.id);
                            return (
                              <td key={s.id} className="px-2 py-2 text-right tabular-nums">
                                {here.length && (rode || sum > 0) ? points(sum) : rode ? "✓" : "—"}
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-right font-semibold tabular-nums">{points(r.points)}</td>
                          {context && e && <td className="px-2 py-2 text-right tabular-nums">{e.attended}</td>}
                          {context && e && (
                            <td className="px-2 py-2">
                              <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[e.status]}`}>{text(e.status, e.missing)}</span>
                            </td>
                          )}
                          {showMode && (
                            <td className="px-2 py-2">
                              {r.riderKey.startsWith("name:") ? "—" : from ? (
                                <span className="whitespace-nowrap text-xs font-semibold text-emerald-700 dark:text-emerald-400">Binomio desde {from}</span>
                              ) : r.key === r.riderKey ? (
                                <SwitchBinomioButton seriesId={data.seriesId ?? ""} riderId={r.riderKey} />
                              ) : null}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
