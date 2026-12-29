"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FIRST_PUBLIC_YEAR, type SeasonSettings } from "@/lib/season/calendar";
import { requiredShows } from "@/lib/season/eligibility";
import { saveSeasonSettingsAction } from "./actions";

const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const label = "grid content-start gap-1 text-sm font-medium text-slate-700 dark:text-slate-300";
const hint = "text-xs font-normal text-slate-500 dark:text-slate-400";

export default function SeasonSettingsForm({
  seriesId,
  year,
  initial,
  events,
}: {
  seriesId: string;
  year: number;
  initial: SeasonSettings;
  events: { id: string; name: string; start: string }[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const patch = (p: Partial<SeasonSettings>) => setForm((prev) => ({ ...prev, ...p }));

  const regular = form.shows && form.shows > 1 ? form.shows - 1 : 0;
  const required = regular > 0 ? requiredShows(regular + 1, form.min_pct) : 0;

  async function save() {
    setSaving(true);
    setStatus(null);
    const res = await saveSeasonSettingsAction(seriesId, year, form);
    setSaving(false);
    setStatus({ ok: !!res?.ok, msg: res?.message ?? (res?.ok ? "Guardado." : "No se pudo guardar.") });
    if (res?.ok) router.refresh();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Temporada {year}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>
          Inicio
          <input type="date" value={form.starts_on} onChange={(e) => patch({ starts_on: e.target.value })} className={input} />
        </label>
        <label className={label}>
          Fin
          <input type="date" value={form.ends_on} onChange={(e) => patch({ ends_on: e.target.value })} className={input} />
        </label>
        <label className={label}>
          Concursos en la temporada
          <input
            type="number"
            min={2}
            value={form.shows ?? ""}
            onChange={(e) => patch({ shows: e.target.value === "" ? null : Number(e.target.value) })}
            className={input}
          />
          <span className={hint}>Total planeado, incluida la final, aunque aún no estén creados.</span>
        </label>
        <label className={label}>
          Asistencia mínima (%)
          <input type="number" min={1} max={100} value={form.min_pct} onChange={(e) => patch({ min_pct: Number(e.target.value) })} className={input} />
          <span className={hint}>Se calcula sobre el total de concursos. Asistir a la final no suma para este mínimo.</span>
        </label>
        <label className={label + " sm:col-span-2"}>
          Final
          <select value={form.final_event_id ?? ""} onChange={(e) => patch({ final_event_id: e.target.value || null })} className={input}>
            <option value="">Aún no está creada</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.start} · {e.name}
              </option>
            ))}
          </select>
        </label>
        {year >= FIRST_PUBLIC_YEAR && (
          <label className="flex items-start gap-2 text-sm font-medium text-slate-700 dark:text-slate-300 sm:col-span-2">
            <input type="checkbox" className="mt-0.5 accent-blue-600" checked={form.published} onChange={(e) => patch({ published: e.target.checked })} />
            <span>
              Publicar la clasificación en la página web
              <span className={`block ${hint}`}>Se actualiza cuando todas las pruebas de un concurso están finalizadas. Sin marcar, la página dice “Próximamente”.</span>
            </span>
          </label>
        )}
      </div>
      {regular > 0 && (
        <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">
          Para premiar se necesitan <b>{required}</b> concursos más la final (temporada de {regular + 1}).
        </p>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button onClick={save} disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
          {saving ? "Guardando…" : "Guardar temporada"}
        </button>
        {status && (
          <span className={"text-sm font-semibold " + (status.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>{status.msg}</span>
        )}
      </div>
    </section>
  );
}
