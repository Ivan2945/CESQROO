import { byName, riderName } from "@/lib/names";
import Link from "next/link";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { fetchAllPages } from "@/lib/db/fetchAllPages";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { linkRiderToHorseAction, unlinkRiderFromHorseAction, updateHorseAction } from "../actions";
import { createHorseTestAction, updateHorseTestAction } from "../tests-actions";
import MoveHorseClub from "./MoveHorseClub";
import SendToClub from "../../SendToClub";
import {
  Field,
  NoClub,
  PageHeader,
  StatusBadge,
  TEST_BADGE,
  addDaysISO,
  card,
  danger,
  fmtDate,
  cogginsStatus,
  ghost,
  input,
  muted,
  page,
  primary,
  rowLink,
  sectionTitle,
  th,
  thead,
  todayISO,
} from "../../ui";
import { HORSE_STATUSES, isTracked } from "@/lib/recordStatus";

type RiderHorseLinkRow = {
  rider_id: string;
  relationship: string | null;
  created_at: string;
};

type RiderRow = {
  id: string;
  first_name: string;
  last_name: string;
  full_name: string | null;
  status: string | null;
  reg_number: string | null;
  club_id: string | null;
  clubs: { name: string } | null;
};

export default async function HorseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: horseId } = await params;

  const { supabase, clubId, profile } = await requireClubAdmin();

  if (!clubId && profile.role !== "admin") return <NoClub />;

  if (!horseId || horseId === "undefined") {
    return (
      <div className={page}>
        <PageHeader title="Caballo no válido" back={{ href: "/club/horses", label: "Caballos" }} />
      </div>
    );
  }

  let horseQuery = supabase
    .from("horses")
    .select("id, club_id, reg_number, name, sex, birth_year, microchip, notes, status")
    .eq("id", horseId)
    .single();

  horseQuery = applyClubScope(horseQuery, profile, clubId);

  const { data: horse, error: horseErr } = await horseQuery;
  if (horseErr) throw new Error(horseErr.message);

  const isAdmin = profile.role === "admin";

  const { data: links, error: linksErr } = await supabaseAdmin.from("rider_horses").select("rider_id, relationship, created_at").eq("horse_id", horseId);
  if (linksErr) throw new Error(linksErr.message);

  const typedLinks = (links ?? []) as RiderHorseLinkRow[];
  const riderIds = typedLinks.map((l) => l.rider_id);
  const linkedSet = new Set(riderIds);

  const allRiders: RiderRow[] = await fetchAllPages<any>((from, to) =>
    supabaseAdmin
      .from("riders")
      .select("id, first_name, last_name, full_name, status, reg_number, club_id, clubs:club_id ( name )")
      .order("id", { ascending: true })
      .range(from, to)
  );

  const linkedById = new Map<string, RiderRow>(allRiders.filter((r) => linkedSet.has(r.id)).map((r) => [r.id, r] as const));
  const otherClub = (r: RiderRow) => (r.club_id !== horse.club_id ? r.clubs?.name ?? "otro club" : null);
  const riderLabel = (r: RiderRow) => [riderName(r), r.reg_number, otherClub(r)].filter(Boolean).join(" · ");
  const availableRiders = allRiders
    .filter((r) => !linkedSet.has(r.id) && isTracked(r.status))
    .sort((x, y) => Number(x.club_id !== horse.club_id) - Number(y.club_id !== horse.club_id) || byName(riderName)(x, y));

  let testsQuery = supabase
    .from("horse_tests")
    .select("id, club_id, test_type, reg_number, test_date, expires_on, result, source_path, created_at")
    .eq("horse_id", horseId)
    .order("expires_on", { ascending: false });

  testsQuery = applyClubScope(testsQuery, profile, clubId);

  const { data: tests, error: testsErr } = await testsQuery;
  if (testsErr) throw new Error(testsErr.message);

  const today = todayISO();
  const in30 = addDaysISO(30);
  const clubRows = ((await supabaseAdmin.from("clubs").select("id, name, archived_at").order("name", { ascending: true })).data ?? []) as { id: string; name: string; archived_at: string | null }[];
  const allClubs = clubRows.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name }));
  const { data: pendingTransferRow } = await supabaseAdmin
    .from("club_transfers")
    .select("id, to_club_id")
    .eq("kind", "horse")
    .eq("record_id", horseId)
    .eq("status", "pending")
    .maybeSingle();
  const pendingTransfer = pendingTransferRow
    ? { id: pendingTransferRow.id as string, toClubName: allClubs.find((c) => c.id === pendingTransferRow.to_club_id)?.name ?? "otro club" }
    : null;

  const subtitle = [horse.reg_number, horse.sex, horse.birth_year ? `Nac. ${horse.birth_year}` : null, horse.microchip ? `Chip ${horse.microchip}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={page}>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {horse.name}
            <StatusBadge status={horse.status} />
          </span>
        }
        subtitle={subtitle || undefined}
        back={{ href: "/club/horses", label: "Caballos" }}
      />

      <div className="grid gap-5 lg:grid-cols-5">
        <form action={updateHorseAction.bind(null, horseId)} className={card + " lg:col-span-3"}>
          <input type="hidden" name="horse_id" value={horseId} />
          {isAdmin ? <input type="hidden" name="club_id" value={horse.club_id} /> : null}
          <h2 className={sectionTitle + " mb-4"}>Datos del caballo</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre">
              <input defaultValue={horse.name} name="name" required className={input} />
            </Field>
            <Field label="Estatus">
              <select defaultValue={horse.status} name="status" className={input}>
                {HORSE_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sexo">
              <input defaultValue={horse.sex ?? ""} name="sex" className={input} />
            </Field>
            <Field label="Año de nacimiento">
              <input defaultValue={horse.birth_year ?? ""} name="birth_year" type="number" className={input} />
            </Field>
            <Field label="No. de registro">
              <input
                defaultValue={horse.reg_number ?? ""}
                name="reg_number"
                readOnly={!isAdmin}
                className={input + " font-mono" + (isAdmin ? "" : " cursor-not-allowed opacity-70")}
              />
            </Field>
            <Field label="Microchip">
              <input defaultValue={horse.microchip ?? ""} name="microchip" className={input} />
            </Field>
            <Field label="Notas" className="sm:col-span-2">
              <textarea defaultValue={horse.notes ?? ""} name="notes" rows={3} className={input} />
            </Field>
          </div>
          <div className="mt-5 flex justify-end">
            <button type="submit" className={primary}>
              Guardar cambios
            </button>
          </div>
        </form>

        <section className={card + " lg:col-span-2"}>
          <h2 className={sectionTitle + " mb-3"}>Jinetes</h2>
          {typedLinks.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {typedLinks.map((l) => {
                const r = linkedById.get(l.rider_id);
                return (
                  <li key={l.rider_id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      {r ? (
                        <Link href={`/club/riders/${r.id}`} className={rowLink}>
                          {riderName(r)}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{l.rider_id}</span>
                      )}
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {r ? <StatusBadge status={r.status} /> : null}
                        {r?.reg_number ? <span className="font-mono">{r.reg_number}</span> : null}
                        {r && otherClub(r) ? <span>{otherClub(r)}</span> : null}
                        {l.relationship ? <span>{l.relationship}</span> : null}
                      </div>
                    </div>
                    <form action={unlinkRiderFromHorseAction.bind(null, horseId, l.rider_id)}>
                      {isAdmin ? <input type="hidden" name="club_id" value={horse.club_id} /> : null}
                      <button type="submit" className={danger}>
                        Desvincular
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={muted}>Sin jinetes vinculados.</p>
          )}

          <form
            action={linkRiderToHorseAction.bind(null, horseId)}
            className="mt-4 grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-700"
          >
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Vincular jinete</span>
            <select name="rider_id" required className={input}>
              <option value="">Seleccione jinete…</option>
              {availableRiders.map((r) => (
                <option key={r.id} value={r.id}>
                  {riderLabel(r)}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input name="relationship" placeholder="Relación (opcional)" className={input} />
              <button type="submit" className={ghost + " shrink-0 py-2"}>
                Vincular
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className={card}>
        <div className="mb-3">
          <h2 className={sectionTitle}>Coggins</h2>
          <p className={muted + " mt-1"}>
            La vigencia es de 180 días desde la fecha de la prueba (automático). Se marcan “por vencer” las que vencen antes del {fmtDate(in30)}.
          </p>
        </div>

        {tests?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>Estado</th>
                  <th className={th}>Tipo</th>
                  <th className={th}>No. registro</th>
                  <th className={th}>Fecha</th>
                  <th className={th}>Vence</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {tests.map((t: any) => {
                  const s = TEST_BADGE[cogginsStatus(t, today, in30)];
                  const formId = `test-${t.id}`;
                  return (
                    <tr key={t.id} className={"border-b border-slate-100 dark:border-slate-800 " + s.row}>
                      <td className="py-2 pr-3">
                        <form id={formId} action={updateHorseTestAction}>
                          <input type="hidden" name="horse_id" value={horseId} />
                          <input type="hidden" name="test_id" value={t.id} />
                          {isAdmin ? <input type="hidden" name="club_id" value={t.club_id} /> : null}
                        </form>
                        <span className={"inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + s.badge}>{s.text}</span>
                      </td>
                      <td className="py-2 pr-3">
                        <input form={formId} name="test_type" defaultValue={t.test_type} className={input + " min-w-40"} />
                      </td>
                      <td className="py-2 pr-3">
                        <input form={formId} name="reg_number" defaultValue={t.reg_number ?? ""} placeholder="—" className={input + " min-w-24"} />
                      </td>
                      <td className="py-2 pr-3">
                        <input form={formId} name="test_date" type="date" defaultValue={t.test_date} required className={input} />
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap font-semibold" title="Fecha de prueba + 180 días">
                        {fmtDate(t.expires_on)}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        {t.source_path ? (
                          <a href={`/club/tests/pdf/${t.id}`} target="_blank" rel="noreferrer" className={ghost + " mr-2"}>
                            PDF
                          </a>
                        ) : null}
                        <button form={formId} type="submit" className={ghost}>
                          Guardar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={muted}>Este caballo no tiene pruebas registradas.</p>
        )}

        <form action={createHorseTestAction} className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
          <input type="hidden" name="horse_id" value={horseId} />
          {isAdmin ? <input type="hidden" name="club_id" value={horse.club_id} /> : null}
          <h3 className="mb-3 text-sm font-bold">Agregar prueba</h3>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Tipo de prueba" className="min-w-56 flex-1">
              <input name="test_type" defaultValue="Mandatory 6-month test" className={input} />
            </Field>
            <Field label="No. registro (opcional)" className="w-44">
              <input name="reg_number" className={input} />
            </Field>
            <Field label="Fecha de prueba" className="w-44">
              <input name="test_date" type="date" required className={input} />
            </Field>
            <button type="submit" className={primary}>
              Agregar prueba
            </button>
          </div>
        </form>
      </section>
      {isAdmin ? (
        <section className={card}>
          <h2 className={sectionTitle + " mb-3"}>Cambiar de club</h2>
          <MoveHorseClub horseId={horseId} currentClubId={horse.club_id} clubs={allClubs} />
        </section>
      ) : (
        <section className={card}>
          <h2 className={sectionTitle + " mb-1"}>Enviar a otro club</h2>
          <p className={muted + " mb-3"}>El caballo cambia de club cuando el club destino acepte la solicitud.</p>
          <SendToClub kind="horse" recordId={horseId} recordName={horse.name} currentClubId={horse.club_id} clubs={allClubs} pendingTransfer={pendingTransfer} />
        </section>
      )}
    </div>
  );
}
