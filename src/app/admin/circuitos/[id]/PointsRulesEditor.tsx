"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ScopeRule } from "@/lib/events/standingsData";
import type { PointsEntity, PointsEligibility } from "@/lib/scoring/standings";
import { saveSeriesPointsAction } from "../actions";

type Scopes = { mini_series: Required<ScopeRule>; season: Required<ScopeRule> };

const select =
  "rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white";

const SCOPES: { key: keyof Scopes; label: string }[] = [
  { key: "mini_series", label: "Fin de semana" },
  { key: "season", label: "Campeonato estatal" },
];

export default function PointsRulesEditor({ seriesId, heights, initial }: { seriesId: string; heights: string[]; initial: Scopes }) {
  const router = useRouter();
  const [scopes, setScopes] = useState<Scopes>(initial);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const patch = (k: keyof Scopes, p: Partial<Required<ScopeRule>>) => setScopes((prev) => ({ ...prev, [k]: { ...prev[k], ...p } }));
  const setEntity = (k: keyof Scopes, h: string, v: PointsEntity) =>
    setScopes((prev) => ({ ...prev, [k]: { ...prev[k], entity_by_height: { ...prev[k].entity_by_height, [h]: v } } }));

  async function save() {
    setSaving(true);
    setStatus(null);
    const res = await saveSeriesPointsAction(seriesId, scopes);
    setSaving(false);
    setStatus({ ok: !!res?.ok, msg: res?.message ?? (res?.ok ? "Guardado." : "No se pudo guardar.") });
    if (res?.ok) router.refresh();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h3 className="font-semibold text-slate-900 dark:text-white">Puntos</h3>
      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
        Cada sistema se calcula por separado. <b>A elección</b>: el jinete puntúa como jinete (con el primer caballo con el
        que compite en la prueba) hasta que se cambie a binomio en Premiación; el cambio es permanente en la temporada.
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
        {SCOPES.map(({ key, label }) => {
          const r = scopes[key];
          return (
            <div key={key} className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <input type="checkbox" className="accent-blue-600" checked={r.enabled} onChange={(e) => patch(key, { enabled: e.target.checked })} />
                {label}
              </label>
              {r.enabled && (
                <div className="mt-3 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <label className="grid gap-1">
                    No registrados
                    <select className={select} value={r.eligibility} onChange={(e) => patch(key, { eligibility: e.target.value as PointsEligibility })}>
                      <option value="all">Todos puntúan</option>
                      <option value="zero">Conservan lugar, 0 puntos</option>
                      <option value="exclude">Se excluyen (los demás suben)</option>
                    </select>
                  </label>
                  <label className="grid gap-1">
                    Tope diario
                    <select className={select} value={r.per_day_cap} onChange={(e) => patch(key, { per_day_cap: e.target.value as "first_class" | "none" })}>
                      <option value="first_class">Solo la 1ª prueba del día</option>
                      <option value="none">Todas las pruebas</option>
                    </select>
                  </label>
                  <div>
                    <span className="mb-1 block">Puntos por altura</span>
                    <div className="space-y-1">
                      {heights.filter((h) => key === "season" || h !== "Cruces").map((h) => (
                        <div key={h} className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {h}
                            {h === "Cruces" && <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">1 punto por participar</span>}
                          </span>
                          <select className={select} value={r.entity_by_height[h] ?? "binomio"} onChange={(e) => setEntity(key, h, e.target.value as PointsEntity)}>
                            <option value="binomio">Binomio</option>
                            <option value="rider">Jinete</option>
                            {h !== "Cruces" && <option value="choice">A elección</option>}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button onClick={save} disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
          {saving ? "Guardando…" : "Guardar puntos"}
        </button>
        {status && (
          <span className={"text-sm font-semibold " + (status.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>{status.msg}</span>
        )}
      </div>
    </section>
  );
}
