"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicSeason, PublicShow, PublicTable } from "@/lib/season/public";

const title = "font-[family-name:var(--font-title)] text-[21px] font-bold leading-tight text-[#0d1b2a]";
const card = "rounded-[14px] border border-[#e3e8ef] bg-white p-5 sm:p-7";
const muted = "text-[#4a5568]";
const pill = "inline-block rounded-full bg-[#e8f1fb] px-3 py-1 text-[13px] font-semibold text-[#123f7a]";

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function dateRange(start: string, end: string) {
  const parts = (iso: string) => {
    const d = new Date(`${iso}T12:00:00Z`);
    return { day: d.getUTCDate(), month: d.toLocaleDateString("es-MX", { month: "long", timeZone: "UTC" }) };
  };
  const a = parts(start);
  const b = parts(end);
  if (start === end) return `${a.day} de ${a.month}`;
  return a.month === b.month ? `${a.day} – ${b.day} de ${b.month}` : `${a.day} de ${a.month} – ${b.day} de ${b.month}`;
}

function Standings({ table, counted }: { table: PublicTable; counted: PublicSeason["counted"] }) {
  return (
    <div className="mt-6 first:mt-0">
      <h3 className="mb-2 text-[15px] font-semibold text-[#0d1b2a]">
        {table.height} · {table.section}
        {table.byRider && !table.participation && <span className={`ml-2 text-[13px] font-normal ${muted}`}>puntos por jinete</span>}
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px] text-[#0d1b2a]">
          <thead>
            <tr className={`border-b border-[#e3e8ef] text-[12px] ${muted}`}>
              {!table.participation && <th className="w-12 py-2 pr-2 text-left font-semibold">Lugar</th>}
              <th className="py-2 pr-2 text-left font-semibold">Jinete</th>
              {counted.map((s) => (
                <th key={s.id} className="hidden px-2 py-2 text-right font-semibold sm:table-cell">{s.code}</th>
              ))}
              <th className="px-2 py-2 text-right font-semibold">Concursos</th>
              <th className="py-2 pl-2 text-right font-semibold">Puntos</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.key} className="border-b border-[#eef1f5] last:border-0">
                {!table.participation && <td className="py-2.5 pr-2 align-top font-semibold tabular-nums text-[#1c5fae]">{r.place}</td>}
                <td className="py-2.5 pr-2">
                  <div className="font-semibold">{r.rider}</div>
                  <div className={`text-[13px] ${muted}`}>{[r.horse, r.club].filter(Boolean).join(" · ")}</div>
                </td>
                {r.byShow.map((n, i) => (
                  <td key={counted[i].id} className="hidden px-2 py-2.5 text-right align-top tabular-nums sm:table-cell">{n == null ? "—" : points(n)}</td>
                ))}
                <td className="px-2 py-2.5 text-right align-top tabular-nums">{r.attended}</td>
                <td className="py-2.5 pl-2 text-right align-top font-bold tabular-nums">{points(r.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ShowRow({ show }: { show: PublicShow }) {
  const body = (
    <>
      <div className="min-w-0">
        <div className="font-semibold text-[#0d1b2a]">
          {show.code && <span className="mr-2 text-[#1c5fae]">{show.code}</span>}
          {show.name}
        </div>
        <div className={`text-[13px] ${muted}`}>{[dateRange(show.start, show.end), show.host].filter(Boolean).join(" · ")}</div>
      </div>
      {show.url ? (
        <span className="shrink-0 text-[14px] font-semibold text-[#1c5fae]">{show.state === "live" ? "En vivo ↗" : "Resultados ↗"}</span>
      ) : (
        <span className={`shrink-0 text-[13px] ${muted}`}>{show.state === "finished" ? "Sin resultados" : "Próximamente"}</span>
      )}
    </>
  );
  const row = "flex items-center justify-between gap-4 border-b border-[#eef1f5] py-3 last:border-0";
  return show.url ? (
    <a href={show.url} target="_blank" rel="noopener" className={`${row} hover:bg-[#f7fafd]`}>{body}</a>
  ) : (
    <div className={row}>{body}</div>
  );
}

export default function SeasonEmbed({ season }: { season: PublicSeason }) {
  const root = useRef<HTMLDivElement>(null);
  const heights = [...new Set(season.tables.map((t) => t.height))];
  const [height, setHeight] = useState(heights[0] ?? "");

  useEffect(() => {
    const el = root.current;
    if (!el || window.parent === window) return;
    const report = () => window.parent.postMessage({ type: "cesqroo-altura", height: Math.ceil(el.getBoundingClientRect().height) + 8 }, "*");
    const observer = new ResizeObserver(report);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const last = season.shows.filter((s) => season.counted.some((c) => c.id === s.id)).pop();

  return (
    <div ref={root} className="space-y-6">
      <section className={card}>
        <h2 className={title}>Clasificación general</h2>
        {season.published ? (
          <>
            <p className={`mt-1 text-[15px] ${muted}`}>
              Puntos acumulados por categoría{last ? `, actualizados hasta ${last.name}` : ""}.
            </p>
            <div className="my-5 flex flex-wrap gap-2">
              {heights.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={h === height}
                  onClick={() => setHeight(h)}
                  className={
                    "rounded-full px-4 py-1.5 text-[14px] font-semibold " +
                    (h === height ? "bg-[#1c5fae] text-white" : "bg-[#e8f1fb] text-[#123f7a] hover:bg-[#d5e6f8]")
                  }
                >
                  {h}
                </button>
              ))}
            </div>
            {season.tables.filter((t) => t.height === height).map((t) => (
              <Standings key={`${t.height}|${t.section}`} table={t} counted={season.counted} />
            ))}
          </>
        ) : (
          <>
            <p className={`mb-3 mt-1 text-[15px] ${muted}`}>Puntos acumulados por categoría a lo largo de la temporada.</p>
            <span className={pill}>Próximamente</span>
          </>
        )}
      </section>

      <section className={card}>
        <h2 className={title}>Resultados por fecha</h2>
        <p className={`mb-2 mt-1 text-[15px] ${muted}`}>Listas de entrada y resultados de cada concurso, en vivo durante la competencia.</p>
        {season.shows.length ? season.shows.map((s) => <ShowRow key={s.id} show={s} />) : <span className={pill}>Próximamente</span>}
      </section>
    </div>
  );
}
