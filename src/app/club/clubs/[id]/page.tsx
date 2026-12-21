import { currentInscritos } from "@/lib/memberships/inscritos";
import { byName, riderName } from "@/lib/names";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import ArchiveClub from "./ArchiveClub";
import { supabaseAdmin } from "@/lib/supabase/admin";
import ClubForm, { type ClubInfo } from "./ClubForm";
import {
  InscritoBadge,
  PageHeader,
  Stat,
  StatusBadge,
  TestBadge,
  addDaysISO,
  card,
  cogginsStatus,
  ghost,
  latestByHorse,
  muted,
  page,
  regTag,
  rowLink,
  sectionTitle,
  todayISO,
} from "../../ui";
import { isTracked } from "@/lib/recordStatus";

export const dynamic = "force-dynamic";

export default async function ClubDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profile, clubId } = await requireClubAdmin();
  const isAdmin = profile.role === "admin";
  if (!isAdmin && clubId !== id) notFound();

  const { data: club } = await supabaseAdmin.from("clubs").select("*").eq("id", id).maybeSingle();
  if (!club) notFound();

  const [ridersRes, horsesRes, testsRes, usersRes] = await Promise.all([
    supabaseAdmin.from("riders").select("id, reg_number, first_name, last_name, full_name, status").eq("club_id", id),
    supabaseAdmin.from("horses").select("id, reg_number, name, status").eq("club_id", id).order("name", { ascending: true }),
    supabaseAdmin.from("horse_tests").select("horse_id, test_date, expires_on, result").eq("club_id", id),
    supabaseAdmin.from("profiles").select("user_id, name, role").eq("club_id", id),
  ]);

  const riders = ((ridersRes.data ?? []) as { id: string; reg_number: string | null; first_name: string; last_name: string; full_name: string | null; status: string | null }[])
    .filter((r) => isTracked(r.status))
    .sort(byName(riderName));
  const horses = ((horsesRes.data ?? []) as { id: string; reg_number: string | null; name: string; status: string | null }[]).filter((h) => isTracked(h.status));
  const users = (usersRes.data ?? []) as { user_id: string; name: string | null; role: string }[];
  const latest = latestByHorse((testsRes.data ?? []) as { horse_id: string; test_date: string; expires_on: string; result: string | null }[]);

  const inscritos = await currentInscritos();
  const today = todayISO();
  const in30 = addDaysISO(30);
  const activeRiders = riders.filter((r) => isTracked(r.status));
  const activeHorses = horses.filter((h) => isTracked(h.status));
  const cogginsOk = activeHorses.filter((h) => {
    const s = cogginsStatus(latest.get(h.id), today, in30);
    return s === "valid" || s === "expiring";
  }).length;
  const cogginsBad = activeHorses.length - cogginsOk;

  const contact = [club.representative, club.phone, club.email].filter(Boolean).join(" · ");

  return (
    <div className={page}>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {club.name}
            {club.short_name ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">{club.short_name}</span> : null}
            {club.kind === "visitante" ? <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-300">Visitante</span> : null}
            {club.archived_at ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600">Archivado</span> : null}
          </span>
        }
        subtitle={contact || [club.city, club.state].filter(Boolean).join(", ") || undefined}
        back={isAdmin ? { href: "/club/clubs", label: "Clubes" } : undefined}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={isAdmin ? `/club/riders?club=${id}` : "/club/riders"} className={ghost + " py-2"}>
              Jinetes
            </Link>
            <Link href={isAdmin ? `/club/horses?club=${id}` : "/club/horses"} className={ghost + " py-2"}>
              Caballos
            </Link>
            <Link href={isAdmin ? `/club/tests?club=${id}` : "/club/tests"} className={ghost + " py-2"}>
              Coggins
            </Link>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={`Jinetes · ${activeRiders.filter((r) => inscritos.riders.has(r.id)).length} inscritos`} value={activeRiders.length} />
        <Stat label={`Caballos · ${activeHorses.filter((h) => inscritos.horses.has(h.id)).length} inscritos`} value={activeHorses.length} />
        <Stat label="Coggins vigentes" value={cogginsOk} tone="green" href={isAdmin ? `/club/tests?club=${id}&estado=valid` : "/club/tests?estado=valid"} />
        <Stat label="Coggins pendientes" value={cogginsBad} tone={cogginsBad ? "red" : "green"} href={isAdmin ? `/club/tests?club=${id}` : "/club/tests"} />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ClubForm club={club as ClubInfo} isAdmin={isAdmin} />
        </div>

        <div className="space-y-5 lg:col-span-2">
          <section className={card}>
            <h2 className={sectionTitle + " mb-3"}>Usuarios del portal</h2>
            {users.length ? (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {users.map((u) => (
                  <li key={u.user_id} className="flex items-center justify-between py-2">
                    <span className="font-semibold">{u.name ?? "(sin nombre)"}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{u.role === "club_admin" ? "Admin del club" : u.role}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={muted}>Sin usuarios asignados.</p>
            )}
          </section>

          <section className={card}>
            <h2 className={sectionTitle + " mb-3"}>
              Jinetes <span className="text-slate-400 dark:text-slate-500">({riders.length})</span>
            </h2>
            {riders.length ? (
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800">
                {riders.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/club/riders/${r.id}`} className={rowLink}>
                      {riderName(r)}
                    </Link>
                    {inscritos.riders.has(r.id) ? <InscritoBadge year={inscritos.year} /> : null}
                    <span className={regTag + " ml-auto mr-2"}>{r.reg_number}</span>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className={muted}>Sin jinetes.</p>
            )}
          </section>

          <section className={card}>
            <h2 className={sectionTitle + " mb-3"}>
              Caballos <span className="text-slate-400 dark:text-slate-500">({horses.length})</span>
            </h2>
            {horses.length ? (
              <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800">
                {horses.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/club/horses/${h.id}`} className={rowLink}>
                      {h.name}
                    </Link>
                    {inscritos.horses.has(h.id) ? <InscritoBadge year={inscritos.year} /> : null}
                    <span className={regTag + " ml-auto mr-2"}>{h.reg_number}</span>
                    {isTracked(h.status) ? <TestBadge status={cogginsStatus(latest.get(h.id), today, in30)} /> : <StatusBadge status={h.status} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={muted}>Sin caballos.</p>
            )}
          </section>
        </div>
      </div>
      {isAdmin ? (
        <section className={card}>
          <h2 className={sectionTitle + " mb-1"}>{club.archived_at ? "Club archivado" : "Archivar club"}</h2>
          <p className={muted + " mb-3"}>
            {club.archived_at
              ? "El club y sus registros no cuentan en estadísticas, avisos ni listas de inscripción."
              : "Archiva el club y todos sus jinetes y caballos. Se conservan sus vínculos e historial."}
          </p>
          <ArchiveClub clubId={club.id} clubName={club.name} archived={!!club.archived_at} />
        </section>
      ) : null}
    </div>
  );
}
