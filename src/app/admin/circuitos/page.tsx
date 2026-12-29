import { circuitHost } from "@/lib/apps/hosts";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createSeriesAction } from "./actions";

export const dynamic = "force-dynamic";

const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";

export default async function CircuitosPage() {
  await requireAdmin();

  const [{ data: series }, { data: regions }, { data: events }] = await Promise.all([
    supabaseAdmin.from("series").select("id, name, slug, subdomain, is_active, region_id").order("name"),
    supabaseAdmin.from("regions").select("id, name").order("name"),
    supabaseAdmin.from("events").select("series_id"),
  ]);
  const regionName = new Map((regions ?? []).map((r) => [r.id as string, r.name as string]));
  const eventCount = new Map<string, number>();
  for (const e of events ?? []) if (e.series_id) eventCount.set(e.series_id as string, (eventCount.get(e.series_id as string) ?? 0) + 1);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Circuitos</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Cada circuito tiene sus valores por defecto (alturas, secciones, precios, nominación). Los eventos nuevos los copian.
        </p>
      </div>

      <div className="space-y-3">
        {(series ?? []).map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
          >
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">
                <Link href={`/admin/circuitos/${s.id}`} className="hover:text-blue-700 dark:hover:text-blue-400">{s.name}</Link>
                {!s.is_active && (
                  <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                    Inactivo
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {regionName.get(s.region_id as string) ?? "—"} · {circuitHost(s.subdomain as string)} · /{s.slug}/
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-sm">
              <span className="text-slate-500 dark:text-slate-400">{eventCount.get(s.id as string) ?? 0} evento(s)</span>
              <Link href={`/admin/circuitos/${s.id}/temporada`} className="font-semibold text-blue-600 dark:text-blue-400">Temporada</Link>
              <Link href={`/admin/circuitos/${s.id}`} className="font-semibold text-blue-600 dark:text-blue-400">Editar</Link>
            </div>
          </div>
        ))}
        {!(series ?? []).length && <p className="text-slate-500 dark:text-slate-400">No hay circuitos.</p>}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Nuevo circuito</h3>
        <form action={createSeriesAction} className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            Nombre
            <input name="name" required placeholder="Copa Puebla" className={input} />
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            Región
            <select name="region_id" required className={input}>
              {(regions ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            Nombre corto (URL)
            <input name="slug" placeholder="copapuebla" className={input} />
          </label>
          <label className="grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300">
            Subdominio
            <input name="subdomain" placeholder="copapuebla" className={input} />
          </label>
          <div className="sm:col-span-2">
            <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
              + Crear circuito
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
