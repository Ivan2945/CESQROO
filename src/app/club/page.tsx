import Link from "next/link";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import {
  NoClub,
  PageHeader,
  Stat,
  TEST_BADGE,
  TestBadge,
  addDaysISO,
  card,
  fmtDate,
  cogginsStatus,
  ghost,
  muted,
  page,
  primary,
  rowLink,
  sectionTitle,
  td,
  th,
  thead,
  todayISO,
} from "./ui";
import { TRACKED_STATUSES, isTracked } from "@/lib/recordStatus";
import TransfersPanel from "./TransfersPanel";
import { circuitClubs } from "@/lib/circuitClubs";
import { fetchAllPages } from "@/lib/db/fetchAllPages";

export default async function ClubHome() {
  const { supabase, profile, clubId } = await requireClubAdmin();

  if (!clubId && profile.role !== "admin") return <NoClub />;

  const isAdmin = profile.role === "admin";
  const today = todayISO();
  const in30 = addDaysISO(30);

  let clubName: string | null = null;
  if (clubId) {
    const { data, error } = await supabase.from("clubs").select("name").eq("id", clubId).single();
    if (error) throw new Error(error.message);
    clubName = (data as any)?.name ?? null;
  }

  const circuitIds = isAdmin && !clubId ? (await circuitClubs()).map((c) => c.id) : null;

  const testsPromise = fetchAllPages<any>((from, to) => {
    let q = supabase
      .from("horse_tests")
      .select("id, horse_id, test_type, test_date, expires_on, result, horses:horse_id ( id, name, status ), clubs:club_id ( id, name )")
      .order("expires_on", { ascending: true })
      .order("id", { ascending: true });
    q = applyClubScope(q, profile, clubId);
    if (circuitIds) q = q.in("club_id", circuitIds);
    return q.range(from, to);
  });

  let ridersQuery = supabase.from("riders").select("id", { count: "exact", head: true }).in("status", TRACKED_STATUSES);
  ridersQuery = applyClubScope(ridersQuery, profile, clubId);
  if (circuitIds) ridersQuery = ridersQuery.in("club_id", circuitIds);

  let horsesQuery = supabase.from("horses").select("id", { count: "exact", head: true }).in("status", TRACKED_STATUSES);
  horsesQuery = applyClubScope(horsesQuery, profile, clubId);
  if (circuitIds) horsesQuery = horsesQuery.in("club_id", circuitIds);

  const [testRows, ridersRes, horsesRes] = await Promise.all([testsPromise, ridersQuery, horsesQuery]);
  if (ridersRes.error) throw new Error(ridersRes.error.message);
  if (horsesRes.error) throw new Error(horsesRes.error.message);

  const latestByHorse = new Map<string, any>();
  for (const t of testRows) {
    if (t.horses && !isTracked(t.horses.status)) continue;
    const prev = latestByHorse.get(t.horse_id);
    if (!prev || t.expires_on > prev.expires_on) latestByHorse.set(t.horse_id, t);
  }
  const latest = [...latestByHorse.values()];
  const attention = latest
    .map((t) => ({ ...t, status: cogginsStatus(t, today, in30) }))
    .filter((t) => t.status !== "valid")
    .sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  const expired = attention.filter((t) => t.status === "expired" || t.status === "positive").length;
  const expiring = attention.length - expired;

  const greeting = profile.name ? `Hola, ${String(profile.name).split(" ")[0]}` : "Inicio";

  return (
    <div className={page}>
      <PageHeader
        title={greeting}
        subtitle={clubName ?? (isAdmin ? "Vista de administrador · clubes CESQROO" : undefined)}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href="/club/riders/new" className={ghost + " py-2"}>
              + Jinete
            </Link>
            <Link href="/club/horses/new" className={ghost + " py-2"}>
              + Caballo
            </Link>
            <Link href="/club/tests" className={primary}>
              Subir Coggins
            </Link>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Jinetes" value={ridersRes.count ?? 0} href="/club/riders" />
        <Stat label="Caballos" value={horsesRes.count ?? 0} href="/club/horses" />
        <Stat label="Coggins vencidos" value={expired} tone={expired ? "red" : "green"} href="/club/tests" />
        <Stat label="Coggins por vencer (30 días)" value={expiring} tone={expiring ? "amber" : "green"} href="/club/tests" />
      </div>

      <TransfersPanel clubId={clubId} isAdmin={isAdmin} />

      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className={sectionTitle}>Coggins que requieren atención</h2>
            <p className={muted + " mt-0.5"}>Caballos activos con su Coggins más reciente vencido o por vencer antes del {fmtDate(in30)}.</p>
          </div>
          <Link href="/club/tests" className={ghost}>
            Ver todos
          </Link>
        </div>

        {attention.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>Estado</th>
                  <th className={th}>Caballo</th>
                  {isAdmin && !clubId ? <th className={th}>Club</th> : null}
                  <th className={th}>Fecha</th>
                  <th className={th}>Vence</th>
                </tr>
              </thead>
              <tbody>
                {attention.map((t) => (
                  <tr key={t.id} className={"border-b border-slate-100 dark:border-slate-800 " + TEST_BADGE[t.status as keyof typeof TEST_BADGE].row}>
                    <td className={td}>
                      <TestBadge status={t.status} />
                    </td>
                    <td className={td}>
                      <Link href={`/club/horses/${t.horse_id}`} className={rowLink}>
                        {t.horses?.name ?? t.horse_id}
                      </Link>
                    </td>
                    {isAdmin && !clubId ? <td className={td}>{t.clubs?.name ?? "—"}</td> : null}
                    <td className={td}>{fmtDate(t.test_date)}</td>
                    <td className={td + " font-semibold"}>{fmtDate(t.expires_on)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">Todos los Coggins están vigentes.</p>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <QuickLink href="/club/membresias" title="Membresías" text="Inscripción de jinetes y caballos al circuito." />
        <QuickLink href="/club/inscripciones" title="Inscripciones" text="Inscripciones a eventos del club." />
        <QuickLink href="/club/payments" title="Pagos" text="Saldo y pagos del club." />
      </div>
    </div>
  );
}

function QuickLink({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link href={href} className={card + " block transition hover:border-blue-400 dark:hover:border-blue-500"}>
      <div className="font-bold">{title} →</div>
      <div className={muted + " mt-1"}>{text}</div>
    </Link>
  );
}
