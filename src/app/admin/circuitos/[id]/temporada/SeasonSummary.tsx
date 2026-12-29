import type { MatrixRow, SeasonStats } from "@/lib/season/stats";

const card = "rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900";
const heading = "font-semibold text-slate-900 dark:text-white";
const headRow = "border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400";
const bodyRow = "border-b border-slate-100 dark:border-slate-800";
const cell = "px-2 py-2 text-right tabular-nums";

const SHADES = [
  "",
  "bg-blue-50 dark:bg-blue-950/40",
  "bg-blue-100 dark:bg-blue-900/40",
  "bg-blue-200 dark:bg-blue-800/50",
  "bg-blue-300 dark:bg-blue-700/60",
];

const shade = (value: number, max: number) => (value > 0 && max > 0 ? SHADES[Math.max(1, Math.ceil((value / max) * 4))] : "");

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" }).replace(".", "");

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="text-3xl font-bold text-slate-900 dark:text-white">{value}</div>
      <div className="mt-1 text-sm font-medium text-slate-600 dark:text-slate-300">{label}</div>
    </div>
  );
}

function Matrix({ title, note, first, rows, stats, totalLabel }: { title: string; note: string; first: string; rows: MatrixRow[]; stats: SeasonStats; totalLabel: string }) {
  const max = Math.max(0, ...rows.flatMap((r) => r.values));
  return (
    <section className={card}>
      <h3 className={heading}>{title}</h3>
      <p className="mb-3 mt-1 text-xs text-slate-500 dark:text-slate-400">{note}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-slate-900 dark:text-slate-100">
          <thead>
            <tr className={headRow}>
              <th className="py-2 pr-3 text-left">{first}</th>
              {stats.shows.map((s, i) => (
                <th key={s.event.id} className="px-2 py-2 text-right" title={s.event.name}>
                  C{i + 1}
                </th>
              ))}
              <th className="px-2 py-2 text-right">{totalLabel}</th>
              <th className="px-2 py-2 text-right">Concursos</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={bodyRow}>
                <td className="py-2 pr-3 font-medium">{r.label}</td>
                {r.values.map((v, i) => (
                  <td key={i} className={`${cell} ${shade(v, max)}`}>{v || "—"}</td>
                ))}
                <td className={`${cell} font-semibold`}>{r.total}</td>
                <td className={cell}>{r.shows}/{stats.shows.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function SeasonSummary({ stats, planned }: { stats: SeasonStats; planned: number | null }) {
  if (!stats.shows.length) return <p className="text-slate-500 dark:text-slate-400">Aún no hay concursos con resultados en esta temporada.</p>;
  const n = stats.shows.length;
  const maxStarts = Math.max(1, ...stats.shows.map((s) => s.starts));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Tile label="Concursos" value={planned ? `${n} de ${planned}` : n} />
        <Tile label="Participaciones" value={stats.totals.starts} />
        <Tile label="Promedio por concurso" value={Math.round(stats.totals.starts / n)} />
        <Tile label="Jinetes distintos" value={stats.totals.riders} />
        <Tile label="Caballos distintos" value={stats.totals.horses} />
      </div>

      <section className={card}>
        <h3 className={heading}>Concursos</h3>
        <p className="mb-3 mt-1 text-xs text-slate-500 dark:text-slate-400">
          Sin contar cancelaciones ni NP. Nuevos: jinetes que compiten por primera vez en el circuito, según lo registrado en el portal.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-slate-900 dark:text-slate-100">
            <thead>
              <tr className={headRow}>
                <th className="py-2 pr-3 text-left">Concurso</th>
                <th className="py-2 pr-3 text-left">Participaciones</th>
                <th className="px-2 py-2 text-right">Jinetes</th>
                <th className="px-2 py-2 text-right">Nuevos</th>
                <th className="px-2 py-2 text-right">Regresan</th>
                <th className="px-2 py-2 text-right">Caballos</th>
                <th className="px-2 py-2 text-right">Clubes</th>
              </tr>
            </thead>
            <tbody>
              {stats.shows.map((s, i) => (
                <tr key={s.event.id} className={bodyRow}>
                  <td className="py-2 pr-3">
                    <div className="font-medium">C{i + 1} · {s.event.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{shortDate(s.event.start)}</div>
                  </td>
                  <td className="w-56 py-2 pr-3">
                    <div className="flex items-center gap-2">
                      <div className="h-3 rounded-sm bg-blue-600 dark:bg-blue-500" style={{ width: `${(s.starts / maxStarts) * 75}%` }} />
                      <span className="font-semibold tabular-nums">{s.starts}</span>
                    </div>
                  </td>
                  <td className={cell}>{s.riders}</td>
                  <td className={cell}>{s.newRiders}</td>
                  <td className={cell}>{s.riders - s.newRiders}</td>
                  <td className={cell}>{s.horses}</td>
                  <td className={cell}>{s.clubs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Matrix title="Participaciones por prueba" note="Salidas por altura en cada concurso." first="Prueba" rows={stats.byHeight} stats={stats} totalLabel="Total" />
      <Matrix title="Jinetes por club" note="Jinetes distintos de cada club en cada concurso." first="Club" rows={stats.ridersByClub} stats={stats} totalLabel="Distintos" />

      <details className={`${card} group`}>
        <summary className="flex cursor-pointer list-none items-center justify-between">
          <span className={heading}>Asistencia por jinete ({stats.riders.length})</span>
          <span className="text-slate-400 transition group-open:rotate-180">▾</span>
        </summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm text-slate-900 dark:text-slate-100">
            <thead>
              <tr className={headRow}>
                <th className="py-2 pr-3 text-left">Jinete</th>
                <th className="py-2 pr-3 text-left">Club</th>
                {stats.shows.map((s, i) => (
                  <th key={s.event.id} className="px-2 py-2 text-center" title={s.event.name}>C{i + 1}</th>
                ))}
                <th className="px-2 py-2 text-right">Concursos</th>
                <th className="px-2 py-2 text-right">Salidas</th>
              </tr>
            </thead>
            <tbody>
              {stats.riders.map((r) => (
                <tr key={r.key} className={bodyRow}>
                  <td className="py-2 pr-3 font-medium">{r.name}</td>
                  <td className="py-2 pr-3 text-slate-500 dark:text-slate-400">{r.club}</td>
                  {r.attended.map((a, i) => (
                    <td key={i} className={"px-2 py-2 text-center " + (a ? "font-bold text-emerald-700 dark:text-emerald-400" : "text-slate-300 dark:text-slate-600")}>{a ? "✓" : "—"}</td>
                  ))}
                  <td className={cell}>{r.shows}/{n}</td>
                  <td className={cell}>{r.starts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
