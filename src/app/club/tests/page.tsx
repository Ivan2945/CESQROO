import Link from "next/link";
import CogginsImport from "./TestsActions.client";
import { SortTh, sortRows, type SortDir } from "../SortTh";
import RemindersPanel from "./RemindersPanel";
import ReportPanel from "./ReportPanel";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { fetchAllPages } from "@/lib/db/fetchAllPages";
import { isTracked } from "@/lib/recordStatus";
import { circuitClubs } from "@/lib/circuitClubs";
import {
  NoClub,
  PageHeader,
  TEST_BADGE,
  TestBadge,
  addDaysISO,
  card,
  cogginsStatus,
  daysBetween,
  fmtDate,
  ghost,
  input,
  latestByHorse,
  muted,
  page,
  rowLink,
  td,
  th,
  thead,
  todayISO,
  type TestStatus,
} from "../ui";

export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const revalidate = 0;

type SP = { estado?: string; q?: string; club?: string; sort?: string; dir?: string };

const ORDER: TestStatus[] = ["positive", "expired", "none", "expiring", "valid"];
const FILTERS: { key: TestStatus | ""; label: string }[] = [
  { key: "", label: "Todos" },
  { key: "positive", label: "Positivos" },
  { key: "expired", label: "Vencidos" },
  { key: "none", label: "Sin Coggins" },
  { key: "expiring", label: "Por vencer" },
  { key: "valid", label: "Vigentes" },
];

export default async function CogginsPage({ searchParams }: { searchParams?: Promise<SP> }) {
  const { supabase, clubId, profile } = await requireClubAdmin();
  if (!clubId && profile.role !== "admin") return <NoClub />;

  const isAdmin = profile.role === "admin";
  const sp = (await searchParams) ?? {};
  const estado = (sp.estado ?? "") as TestStatus | "";
  const q = (sp.q ?? "").trim().toLowerCase();
  const clubFilter = isAdmin ? (sp.club ?? "").trim() : "";

  const today = todayISO();
  const in30 = addDaysISO(30);

  const horsesPage = (from: number, to: number) => {
    let q = supabase
      .from("horses")
      .select("id, reg_number, name, microchip, status, club_id, clubs:club_id ( name )")
      .order("name", { ascending: true })
      .order("id", { ascending: true });
    q = applyClubScope(q, profile, clubId);
    if (clubFilter) q = q.eq("club_id", clubFilter);
    return q.range(from, to);
  };

  const testsPage = (from: number, to: number) => {
    let q = supabase.from("horse_tests").select("id, horse_id, test_type, reg_number, test_date, expires_on, result, source_path").order("id", { ascending: true });
    q = applyClubScope(q, profile, clubId);
    if (clubFilter) q = q.eq("club_id", clubFilter);
    return q.range(from, to);
  };

  const [horseRows, testRows, clubs, importClubsRes] = await Promise.all([
    fetchAllPages<any>(horsesPage),
    fetchAllPages<any>(testsPage),
    isAdmin ? circuitClubs() : Promise.resolve([] as { id: string; name: string }[]),
    isAdmin ? supabase.from("clubs").select("id, name").is("archived_at", null).order("name", { ascending: true }) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const importClubs = (importClubsRes.data ?? []) as { id: string; name: string }[];

  const circuitIds = new Set(clubs.map((c) => c.id));
  const allHorses = isAdmin ? horseRows.filter((h) => circuitIds.has(h.club_id)) : horseRows;
  const latest = latestByHorse(testRows);

  const rows = allHorses
    .filter((h) => isTracked(h.status))
    .map((h) => {
      const t = latest.get(h.id) ?? null;
      return { h, t, status: cogginsStatus(t, today, in30) };
    });

  const counts = Object.fromEntries(ORDER.map((k) => [k, rows.filter((r) => r.status === k).length])) as Record<TestStatus, number>;

  const visible = rows
    .filter((r) => !estado || r.status === estado)
    .filter((r) => !q || String(r.h.name ?? "").toLowerCase().includes(q) || String(r.h.microchip ?? "").includes(q) || String(r.h.reg_number ?? "").toLowerCase().includes(q))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (a.t?.expires_on ?? "").localeCompare(b.t?.expires_on ?? "") || String(a.h.name).localeCompare(String(b.h.name)));

  const sort = sp.sort ?? "";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";
  type Row = (typeof visible)[number];
  const sortKeys: Record<string, (r: Row) => string | number | null> = {
    estado: (r) => `${ORDER.indexOf(r.status)}-${r.t?.expires_on ?? "9999"}`,
    caballo: (r) => r.h.name,
    club: (r) => r.h.clubs?.name ?? null,
    fecha: (r) => r.t?.test_date ?? null,
    vence: (r) => r.t?.expires_on ?? null,
    folio: (r) => r.t?.reg_number ?? null,
  };
  const sortedVisible = sortKeys[sort] ? sortRows(visible, sortKeys[sort], dir) : visible;
  const sortParams = { estado, q, club: clubFilter };
  const sortTh = (label: string, col: string) => <SortTh label={label} col={col} sort={sort} dir={dir} basePath="/club/tests" params={sortParams} />;

  const link = (next: Partial<SP>) => {
    const p = new URLSearchParams();
    const e = next.estado !== undefined ? next.estado : estado;
    const c = next.club !== undefined ? next.club : clubFilter;
    if (e) p.set("estado", e);
    if (q) p.set("q", q);
    if (c) p.set("club", c);
    if (sp.sort) p.set("sort", sp.sort);
    if (sp.dir) p.set("dir", sp.dir);
    const s = p.toString();
    return `/club/tests${s ? `?${s}` : ""}`;
  };

  const showClub = isAdmin && !clubFilter;

  return (
    <div className={page}>
      <PageHeader title="Coggins" subtitle={`AIE · vigencia de 180 días · “Por vencer” = vence antes del ${fmtDate(in30)}`} />

      <div className="grid gap-3 sm:grid-cols-5">
        {(["expired", "none", "expiring", "valid"] as TestStatus[]).map((k) => (
          <Link
            key={k}
            href={link({ estado: estado === k ? "" : k })}
            className={
              card +
              " block transition hover:border-blue-400 dark:hover:border-blue-500 " +
              (estado === k ? "ring-2 ring-blue-600 dark:ring-blue-500" : "")
            }
          >
            <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{TEST_BADGE[k].text}</div>
            <div
              className={
                "mt-1 text-2xl font-bold " +
                (k === "expired" && counts[k]
                  ? "text-red-600 dark:text-red-400"
                  : k === "expiring" && counts[k]
                    ? "text-amber-600 dark:text-amber-400"
                    : k === "valid"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "")
              }
            >
              {counts[k]}
            </div>
          </Link>
        ))}
        <Link
          href={link({ estado: estado === "positive" ? "" : "positive" })}
          className={
            card +
            " block transition hover:border-blue-400 dark:hover:border-blue-500 " +
            (counts.positive ? "border-red-400 dark:border-red-700 " : "") +
            (estado === "positive" ? "ring-2 ring-blue-600 dark:ring-blue-500" : "")
          }
        >
          <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Positivos</div>
          <div className={"mt-1 text-2xl font-bold " + (counts.positive ? "text-red-600 dark:text-red-400" : "")}>{counts.positive}</div>
        </Link>
      </div>

      {isAdmin ? <RemindersPanel /> : null}

      <ReportPanel isAdmin={isAdmin} />

      <CogginsImport
        isAdmin={isAdmin}
        clubs={importClubs}
        defaultClubId={clubFilter || clubId || ""}
        horses={horseRows.map((h) => ({ id: h.id, name: h.name, microchip: h.microchip, status: h.status, club_id: h.club_id }))}
      />

      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <Link
                key={f.key || "all"}
                href={link({ estado: f.key })}
                className={
                  "rounded-full px-3 py-1 text-xs font-semibold transition " +
                  (estado === f.key
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700")
                }
              >
                {f.label}
                {f.key ? ` · ${counts[f.key]}` : ` · ${rows.length}`}
              </Link>
            ))}
          </div>
          <form method="get" className="flex flex-wrap gap-2">
            {estado ? <input type="hidden" name="estado" value={estado} /> : null}
            {sp.sort ? <input type="hidden" name="sort" value={sp.sort} /> : null}
            {sp.dir ? <input type="hidden" name="dir" value={sp.dir} /> : null}
            {isAdmin ? (
              <select name="club" defaultValue={clubFilter} className={input + " w-48"}>
                <option value="">Todos los clubes</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : null}
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar caballo o chip…" className={input + " w-52"} />
            <button type="submit" className={ghost + " py-2"}>
              Buscar
            </button>
          </form>
        </div>

        {visible.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  {sortTh("Estado", "estado")}
                  {sortTh("Caballo", "caballo")}
                  {showClub ? sortTh("Club", "club") : null}
                  {sortTh("Fecha", "fecha")}
                  {sortTh("Vence", "vence")}
                  {sortTh("Folio", "folio")}
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {sortedVisible.map(({ h, t, status }) => {
                  const left = t ? daysBetween(today, t.expires_on) : null;
                  return (
                    <tr key={h.id} className={"border-b border-slate-100 dark:border-slate-800 " + TEST_BADGE[status].row}>
                      <td className={td}>
                        <TestBadge status={status} />
                      </td>
                      <td className={td}>
                        <Link href={`/club/horses/${h.id}`} className={rowLink}>
                          {h.name}
                        </Link>
                        <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{[h.reg_number, h.microchip].filter(Boolean).join(" · ")}</div>
                      </td>
                      {showClub ? <td className={td}>{h.clubs?.name ?? "—"}</td> : null}
                      <td className={td + " whitespace-nowrap"}>{fmtDate(t?.test_date)}</td>
                      <td className={td + " whitespace-nowrap"}>
                        {t ? (
                          <>
                            <span className="font-semibold">{fmtDate(t.expires_on)}</span>
                            {status !== "positive" && left != null ? (
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {left >= 0 ? `faltan ${left} días` : `hace ${-left} días`}
                              </div>
                            ) : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={td + " font-mono text-xs"}>{t?.reg_number ?? "—"}</td>
                      <td className={td + " text-right"}>
                        {t?.source_path ? (
                          <a href={`/club/tests/pdf/${t.id}`} target="_blank" rel="noreferrer" className={ghost}>
                            PDF
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={muted}>Sin caballos en este filtro.</p>
        )}
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Se muestran caballos activos e inactivos{isAdmin ? " de los clubes CESQROO" : ""}. Se toma el Coggins más reciente de cada caballo.</p>
      </section>
    </div>
  );
}
