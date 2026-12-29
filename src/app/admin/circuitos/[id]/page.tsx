import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/requireAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeConfig, TEMPLATE_CONFIG } from "@/lib/events/config";
import ConfigEditor from "@/app/admin/events/[id]/config/ConfigEditor";
import { updateSeriesAction } from "../actions";
import DeleteSeriesButton from "../DeleteSeriesButton";
import PointsRulesEditor from "./PointsRulesEditor";
import { normalizeScopeRule, type SeriesStandingsConfig } from "@/lib/events/standingsData";

export const dynamic = "force-dynamic";

const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const label = "grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300";

export default async function CircuitoPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;

  const [{ data: s }, { data: regions }, { count: events }] = await Promise.all([
    supabaseAdmin.from("series").select("id, name, slug, subdomain, region_id, is_active, default_config, standings_config, coggins_grace_days").eq("id", id).maybeSingle(),
    supabaseAdmin.from("regions").select("id, name").order("name"),
    supabaseAdmin.from("events").select("id", { count: "exact", head: true }).eq("series_id", id),
  ]);
  if (!s) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/admin/circuitos" className="text-sm text-blue-600 dark:text-blue-400">
          ← Circuitos
        </Link>
        <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{s.name}</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">{events ?? 0} evento(s) en este circuito.</p>
        <Link
          href={`/admin/circuitos/${s.id}/temporada`}
          className="mt-3 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Temporada: resumen, ranking y configuración
        </Link>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Datos del circuito</h3>
        <form action={updateSeriesAction} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="id" value={s.id} />
          <label className={label}>
            Nombre
            <input name="name" defaultValue={s.name} required className={input} />
          </label>
          <label className={label}>
            Región
            <select name="region_id" defaultValue={s.region_id} className={input}>
              {(regions ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Nombre corto (URL)
            <input name="slug" defaultValue={s.slug} required className={input} />
          </label>
          <label className={label}>
            Subdominio
            <input name="subdomain" defaultValue={s.subdomain} required className={input} />
          </label>
          <label className={label}>
            Días de gracia del Coggins
            <input name="coggins_grace_days" type="number" min={0} max={365} defaultValue={s.coggins_grace_days ?? 0} className={input} />
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              Días después del vencimiento en que el Coggins aún se acepta sin marcar la inscripción. 0 = debe estar vigente el último día del show.
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input type="checkbox" name="is_active" defaultChecked={s.is_active} className="accent-blue-600" />
            Activo
          </label>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
              Guardar datos
            </button>
            <DeleteSeriesButton id={s.id} name={s.name} events={events ?? 0} />
          </div>
        </form>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Cambiar el nombre corto cambia las URLs de los eventos que se guarden después; los enlaces ya compartidos no se actualizan.
        </p>
      </section>

      <PointsRulesEditor
        seriesId={s.id}
        heights={normalizeConfig(s.default_config ?? TEMPLATE_CONFIG).heights}
        initial={{
          mini_series: normalizeScopeRule(s.standings_config as SeriesStandingsConfig | null, "mini_series"),
          season: normalizeScopeRule(s.standings_config as SeriesStandingsConfig | null, "season"),
        }}
      />

      <ConfigEditor
        mode="series"
        seriesDefaultsId={s.id}
        seriesName={s.name}
        eventId=""
        eventSlug=""
        initialName=""
        initialIsOpen={false}
        initialSaturdayDate={null}
        initialSundayDate={null}
        initialPdfLogo={null}
        initialConfig={normalizeConfig(s.default_config ?? TEMPLATE_CONFIG)}
        initialSeriesId={s.id}
        regions={[]}
        series={[]}
      />
    </div>
  );
}
