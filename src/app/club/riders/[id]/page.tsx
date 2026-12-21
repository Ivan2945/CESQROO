import { riderName } from "@/lib/names";
import Link from "next/link";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { fetchAllPages } from "@/lib/db/fetchAllPages";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { linkHorseToRiderAction, unlinkHorseFromRiderAction, updateRiderAction } from "../actions";
import MoveRiderClub from "./MoveRiderClub";
import SendToClub from "../../SendToClub";
import { Field, NoClub, PageHeader, StatusBadge, card, danger, ghost, input, muted, page, primary, rowLink, sectionTitle } from "../../ui";
import { RIDER_STATUSES, isTracked } from "@/lib/recordStatus";

type RiderHorseLinkRow = {
  horse_id: string;
  relationship: string | null;
  created_at: string;
};

type HorseRow = {
  id: string;
  name: string | null;
  status: string | null;
  reg_number: string | null;
  club_id: string | null;
  clubs: { name: string } | null;
};

export default async function RiderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: riderId } = await params;

  const { supabase, clubId, profile } = await requireClubAdmin();

  if (!clubId && profile.role !== "admin") return <NoClub />;

  if (!riderId || riderId === "undefined") {
    return (
      <div className={page}>
        <PageHeader title="Jinete no válido" back={{ href: "/club/riders", label: "Jinetes" }} />
      </div>
    );
  }

  let riderQuery = supabase
    .from("riders")
    .select("id, club_id, reg_number, first_name, last_name, full_name, email, phone, status")
    .eq("id", riderId)
    .single();

  riderQuery = applyClubScope(riderQuery, profile, clubId);

  const { data: rider, error: riderErr } = await riderQuery;
  if (riderErr) throw new Error(riderErr.message);

  const isAdmin = profile.role === "admin";

  const clubRows = ((await supabaseAdmin.from("clubs").select("id, name, archived_at").order("name", { ascending: true })).data ?? []) as { id: string; name: string; archived_at: string | null }[];
  const clubs = clubRows.map((c) => ({ id: c.id, name: c.name }));
  const targetClubs = clubRows.filter((c) => !c.archived_at).map((c) => ({ id: c.id, name: c.name }));
  const { data: pendingTransferRow } = await supabaseAdmin
    .from("club_transfers")
    .select("id, to_club_id")
    .eq("kind", "rider")
    .eq("record_id", riderId)
    .eq("status", "pending")
    .maybeSingle();
  const pendingTransfer = pendingTransferRow
    ? { id: pendingTransferRow.id as string, toClubName: clubs.find((c) => c.id === pendingTransferRow.to_club_id)?.name ?? "otro club" }
    : null;

  const { data: links, error: linksErr } = await supabaseAdmin.from("rider_horses").select("horse_id, relationship, created_at").eq("rider_id", riderId);
  if (linksErr) throw new Error(linksErr.message);

  const typedLinks = (links ?? []) as RiderHorseLinkRow[];
  const horseIds = typedLinks.map((l) => l.horse_id);
  const linkedSet = new Set(horseIds);

  const allHorses: HorseRow[] = await fetchAllPages<any>((from, to) =>
    supabaseAdmin
      .from("horses")
      .select("id, name, status, reg_number, club_id, clubs:club_id ( name )")
      .order("id", { ascending: true })
      .range(from, to)
  );

  const linkedById = new Map<string, HorseRow>(allHorses.filter((h) => linkedSet.has(h.id)).map((h) => [h.id, h] as const));
  const otherClub = (h: HorseRow) => (h.club_id !== rider.club_id ? h.clubs?.name ?? "otro club" : null);
  const horseLabel = (h: HorseRow) => [h.name ?? "(sin nombre)", h.reg_number, otherClub(h)].filter(Boolean).join(" · ");
  const available = allHorses
    .filter((h) => !linkedSet.has(h.id) && isTracked(h.status))
    .sort((x, y) => Number(x.club_id !== rider.club_id) - Number(y.club_id !== rider.club_id) || String(x.name ?? "").localeCompare(String(y.name ?? "")));

  const clubName = isAdmin ? (clubs as { id: string; name: string }[]).find((c) => c.id === rider.club_id)?.name : null;

  return (
    <div className={page}>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {riderName(rider)}
            <StatusBadge status={rider.status} />
          </span>
        }
        subtitle={[rider.reg_number, clubName].filter(Boolean).join(" · ") || undefined}
        back={{ href: "/club/riders", label: "Jinetes" }}
      />

      <div className="grid gap-5 lg:grid-cols-5">
        <form action={updateRiderAction.bind(null, riderId)} className={card + " lg:col-span-3"}>
          {isAdmin ? <input type="hidden" name="club_id" value={rider.club_id} /> : null}
          <h2 className={sectionTitle + " mb-4"}>Datos del jinete</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre(s)">
              <input defaultValue={rider.first_name} name="first_name" required className={input} />
            </Field>
            <Field label="Apellidos">
              <input defaultValue={rider.last_name} name="last_name" required className={input} />
            </Field>
            <Field label="No. de registro">
              <input
                defaultValue={rider.reg_number ?? ""}
                name="reg_number"
                readOnly={!isAdmin}
                className={input + " font-mono" + (isAdmin ? "" : " cursor-not-allowed opacity-70")}
                title={isAdmin ? "Solo administradores pueden cambiarlo" : "Asignado automáticamente"}
              />
            </Field>
            <Field label="Estatus">
              <select defaultValue={rider.status} name="status" className={input}>
                {RIDER_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Correo">
              <input defaultValue={rider.email ?? ""} name="email" type="email" className={input} />
            </Field>
            <Field label="Teléfono">
              <input defaultValue={rider.phone ?? ""} name="phone" type="tel" className={input} />
            </Field>
          </div>
          <div className="mt-5 flex justify-end">
            <button type="submit" className={primary}>
              Guardar cambios
            </button>
          </div>
        </form>

        <section className={card + " lg:col-span-2"}>
          <h2 className={sectionTitle + " mb-3"}>Caballos</h2>
          {typedLinks.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {typedLinks.map((l) => {
                const h = linkedById.get(l.horse_id);
                return (
                  <li key={l.horse_id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      {h ? (
                        <Link href={`/club/horses/${h.id}`} className={rowLink}>
                          {h.name ?? "(sin nombre)"}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{l.horse_id}</span>
                      )}
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {h ? <StatusBadge status={h.status} /> : null}
                        {h?.reg_number ? <span className="font-mono">{h.reg_number}</span> : null}
                        {h && otherClub(h) ? <span>{otherClub(h)}</span> : null}
                        {l.relationship ? <span>{l.relationship}</span> : null}
                      </div>
                    </div>
                    <form action={unlinkHorseFromRiderAction.bind(null, riderId, l.horse_id)}>
                      {isAdmin ? <input type="hidden" name="club_id" value={rider.club_id} /> : null}
                      <button type="submit" className={danger}>
                        Desvincular
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={muted}>Sin caballos vinculados.</p>
          )}

          <form
            action={linkHorseToRiderAction.bind(null, riderId)}
            className="mt-4 grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-700"
          >
            {isAdmin ? <input type="hidden" name="club_id" value={rider.club_id} /> : null}
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Vincular caballo</span>
            <select name="horse_id" required className={input}>
              <option value="">Seleccione caballo…</option>
              {available.map((h) => (
                <option key={h.id} value={h.id}>
                  {horseLabel(h)}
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

      {isAdmin ? (
        <section className={card}>
          <h2 className={sectionTitle + " mb-3"}>Cambiar de club</h2>
          <MoveRiderClub riderId={riderId} currentClubId={rider.club_id} clubs={targetClubs} />
        </section>
      ) : (
        <section className={card}>
          <h2 className={sectionTitle + " mb-1"}>Enviar a otro club</h2>
          <p className={muted + " mb-3"}>El jinete cambia de club cuando el club destino acepte la solicitud.</p>
          <SendToClub kind="rider" recordId={riderId} recordName={riderName(rider)} currentClubId={rider.club_id} clubs={targetClubs} pendingTransfer={pendingTransfer} />
        </section>
      )}
    </div>
  );
}
