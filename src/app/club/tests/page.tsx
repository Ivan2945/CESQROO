import Link from "next/link";
import TestsActions from "./TestsActions.client";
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
  getTestStatus,
  muted,
  page,
  rowLink,
  sectionTitle,
  td,
  th,
  thead,
  todayISO,
} from "../ui";

export default async function TestsDashboardPage() {
  const { supabase, clubId, profile } = await requireClubAdmin();

  if (!clubId && profile.role !== "admin") return <NoClub />;

  const today = todayISO();
  const in30 = addDaysISO(30);

  let query = supabase
    .from("horse_tests")
    .select("id, club_id, horse_id, test_type, reg_number, test_date, expires_on, result, horses:horse_id ( id, name, status )")
    .order("expires_on", { ascending: true });

  query = applyClubScope(query, profile, clubId);

  const { data: tests, error } = await query;
  if (error) throw new Error(error.message);

  const expired = (tests ?? []).filter((t: any) => t.expires_on < today);
  const expiringSoon = (tests ?? []).filter((t: any) => t.expires_on >= today && t.expires_on <= in30);
  const validLater = (tests ?? []).filter((t: any) => t.expires_on > in30);

  let hq = supabase.from("horses").select("id,name,microchip,status").order("name", { ascending: true });
  hq = applyClubScope(hq, profile, clubId);

  const { data: horses, error: horsesErr } = await hq;
  if (horsesErr) throw new Error(horsesErr.message);

  const clubs =
    profile.role === "admin" ? (await supabase.from("clubs").select("id,name").order("name", { ascending: true })).data ?? [] : [];

  return (
    <div className={page}>
      <PageHeader title="Coggins" subtitle={`Hoy ${fmtDate(today)} · “Por vencer” = vence antes del ${fmtDate(in30)}`} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Vencidos" value={expired.length} tone={expired.length ? "red" : "green"} />
        <Stat label="Por vencer (30 días)" value={expiringSoon.length} tone={expiringSoon.length ? "amber" : "green"} />
        <Stat label="Vigentes" value={validLater.length} tone="green" />
      </div>

      <TestsActions horses={(horses ?? []) as any[]} profile={profile as any} clubs={clubs as any[]} />

      <Section title="Vencidos" items={expired} today={today} in30={in30} />
      <Section title="Por vencer en 30 días" items={expiringSoon} today={today} in30={in30} />

      <details className={card + " group"}>
        <summary className="cursor-pointer list-none text-lg font-bold">
          <span className="mr-2 inline-block transition group-open:rotate-90">›</span>
          Vigentes más de 30 días ({validLater.length})
        </summary>
        <div className="mt-3">
          <Table items={validLater} today={today} in30={in30} />
        </div>
      </details>
    </div>
  );
}

function Section({ title, items, today, in30 }: { title: string; items: any[]; today: string; in30: string }) {
  return (
    <section className={card}>
      <h2 className={sectionTitle + " mb-3"}>
        {title} <span className="text-slate-400 dark:text-slate-500">({items.length})</span>
      </h2>
      <Table items={items} today={today} in30={in30} />
    </section>
  );
}

function Table({ items, today, in30 }: { items: any[]; today: string; in30: string }) {
  if (!items.length) return <p className={muted}>Sin registros.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className={thead}>
            <th className={th}>Estado</th>
            <th className={th}>Caballo</th>
            <th className={th}>Tipo</th>
            <th className={th}>Fecha</th>
            <th className={th}>Vence</th>
            <th className={th}>Folio</th>
            <th className={th}>Resultado</th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => {
            const status = getTestStatus(t.expires_on, today, in30);
            return (
              <tr key={t.id} className={"border-b border-slate-100 dark:border-slate-800 " + TEST_BADGE[status].row}>
                <td className={td}>
                  <TestBadge status={status} />
                </td>
                <td className={td}>
                  <Link href={`/club/horses/${t.horse_id}`} className={rowLink}>
                    {t.horses?.name ?? t.horse_id}
                  </Link>
                  {t.horses?.status && t.horses.status !== "active" ? (
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">({t.horses.status === "inactive" ? "inactivo" : t.horses.status})</span>
                  ) : null}
                </td>
                <td className={td + " text-slate-600 dark:text-slate-300"}>{t.test_type}</td>
                <td className={td + " whitespace-nowrap"}>{fmtDate(t.test_date)}</td>
                <td className={td + " whitespace-nowrap font-semibold"}>{fmtDate(t.expires_on)}</td>
                <td className={td + " font-mono text-xs"}>{t.reg_number ?? "—"}</td>
                <td className={td}>{t.result ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
