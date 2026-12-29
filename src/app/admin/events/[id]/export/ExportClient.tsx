"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type EntrySummary = { height: string; days: string[] };

export default function ExportClient({
  backHref,  eventId,
  eventSlug,
  eventName,
  days,
  heightOrder,
  entries,
}: {
  backHref: string;  eventId: string;
  eventSlug: string;
  eventName: string;
  days: string[];
  heightOrder: string[];
  entries: EntrySummary[];
}) {
  const [day, setDay] = useState(days[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Counts of entries per height for the selected day.
  const countsForDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) {
      if (e.days.includes(day)) m.set(e.height, (m.get(e.height) ?? 0) + 1);
    }
    return m;
  }, [entries, day]);

  // All configured classes, in the event's config order. Every class gets a
  // list (even with 0 entries), so we don't filter by presence.
  const initialOrder = useMemo(() => {
    const ordered = [...heightOrder];
    for (const h of countsForDay.keys()) if (!ordered.includes(h)) ordered.push(h);
    return ordered;
  }, [countsForDay, heightOrder]);

  // Order is fixed by the event config — shown read-only here.
  const order = initialOrder;

  async function download(url: string, payload: object, filename: string) {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "No se pudo generar el archivo.");
      }
      const blob = await res.blob();
      const u = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = u;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(u);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const generate = () =>
    download(`/api/events/${eventSlug}/export`, { day }, `${eventName} - ${day}.xlsx`);

  const downloadPdf = (list: string, label: string) =>
    download(
      `/api/events/${eventSlug}/export-pdf`,
      { day, list },
      `${eventName} - ${day} - ${label}.pdf`
    );

  const downloadResults = (list: string[], label: string) =>
    download(`/api/events/${eventSlug}/results-xlsx`, { days: list }, `${eventName} - ${label} - Resultados.xlsx`);

  const downloadDetail = (list: string[], label: string) =>
    download(
      `/api/events/${eventSlug}/export-pdf`,
      { day: list[0], days: list, list: "detalle" },
      `${eventName} - ${label} - Resultados con tiempos y faltas.pdf`
    );

  const totalForDay = order.reduce((n, h) => n + (countsForDay.get(h) ?? 0), 0);

  const card = "rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900";
  const heading = "font-semibold text-slate-900 dark:text-white";
  const hint = "mt-1 text-xs text-slate-500 dark:text-slate-400";
  const primary = "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60";
  const secondary =
    "rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="mx-auto max-w-2xl">
      <Link href={backHref} className="text-sm text-blue-600 dark:text-blue-400">
        ← Volver al evento
      </Link>
      <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">Exportar</h2>
      <p className="mb-5 text-sm text-slate-500 dark:text-slate-400">{eventName}</p>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-200" htmlFor="export-day">Día</label>
        <select
          id="export-day"
          value={day}
          onChange={(e) => setDay(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:focus:ring-blue-900"
        >
          {days.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {busy ? "Generando…" : `${totalForDay} participación(es) este día`}
        </span>
      </div>

      <div className="space-y-4">
        <section className={card}>
          <h3 className={heading}>Resultados</h3>
          <p className={hint}>Lugar, faltas y tiempos de cada ronda o fase. Las pruebas sin finalizar salen como “en progreso”.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => downloadDetail([day], day)} disabled={busy || !day} className={primary}>
              PDF {day}
            </button>
            {days.length > 1 && (
              <button onClick={() => downloadDetail(days, "Fin de semana")} disabled={busy} className={primary}>
                PDF fin de semana
              </button>
            )}
            <button onClick={() => downloadResults([day], day)} disabled={busy || !day} className={secondary}>
              Excel {day}
            </button>
            {days.length > 1 && (
              <button onClick={() => downloadResults(days, "Fin de semana")} disabled={busy} className={secondary}>
                Excel fin de semana
              </button>
            )}
          </div>
        </section>

        <section className={card}>
          <h3 className={heading}>Listas para publicar</h3>
          <p className={hint}>El orden de las pruebas se define en la configuración del evento.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => downloadPdf("publico", "Publico")} disabled={busy || order.length === 0} className={secondary}>
              Público (PDF)
            </button>
            <button onClick={() => downloadPdf("publico_continuo", "Publico continuo")} disabled={busy || order.length === 0} className={secondary}>
              Público continuo (PDF)
            </button>
            <button onClick={() => downloadPdf("master", "Master List")} disabled={busy || order.length === 0} className={secondary}>
              Master List (PDF)
            </button>
          </div>
        </section>

        <section className={card}>
          <h3 className={heading}>Hojas de trabajo</h3>
          <p className={hint}>Para llenar a mano: oficiales y stewards, una prueba por página.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => downloadPdf("results", "Hoja de resultados")} disabled={busy || order.length === 0} className={secondary}>
              Hoja de resultados en blanco (PDF)
            </button>
            <button onClick={() => downloadPdf("steward", "Stewarding")} disabled={busy || order.length === 0} className={secondary}>
              Stewarding (PDF)
            </button>
            <button onClick={generate} disabled={busy || order.length === 0} className={secondary}>
              Excel (4 hojas)
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
