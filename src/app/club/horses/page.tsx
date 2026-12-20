import MergeSelection from "../MergeSelection";
import { SortTh, sortRows, type SortDir } from "../SortTh";
import { currentInscritos } from "@/lib/memberships/inscritos";
import Link from "next/link";
import {
  InscritoBadge,
  NoClub,
  PageHeader,
  StatusBadge,
  TestBadge,
  addDaysISO,
  card,
  cogginsStatus,
  fmtDate,
  ghost,
  input,
  latestByHorse,
  muted,
  page,
  primary,
  regTag,
  rowLink,
  td,
  th,
  thead,
  todayISO,
  tr,
} from "../ui";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { fetchAllPages } from "@/lib/db/fetchAllPages";
import { HORSE_STATUSES } from "@/lib/recordStatus";

type SearchParams = {
  sort?: string;
  dir?: string;
  q?: string;
  status?: string;
  club?: string;
};

export default async function HorsesPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>;
}) {
  const { supabase, clubId, profile } = await requireClubAdmin();

  if (!clubId && profile.role !== "admin") return <NoClub />;

  const sp = (await searchParams) ?? {};

  const q = (sp.q ?? "").trim();
  const status = (sp.status ?? "").trim();
  const club = (sp.club ?? "").trim();

  const clubs =
    profile.role === "admin"
      ? (
          await supabase
            .from("clubs")
            .select("id, name")
            .order("name", { ascending: true })
        ).data ?? []
      : [];

  const horsesPage = (from: number, to: number) => {
  let query = supabase
    .from("horses")
    .select(
      `
      id,
      reg_number,
      name,
      sex,
      birth_year,
      microchip,
      status,
      created_at,
      club_id,
      clubs:club_id (
        id,
        name
      )
    `
    )
    .order("name", { ascending: true })
    .order("id", { ascending: true });

  query = applyClubScope(query, profile, clubId);

  if (q) query = query.or(`name.ilike.%${q}%,reg_number.ilike.%${q}%,microchip.ilike.%${q}%`);
  if (status) query = query.eq("status", status);
  else query = query.or("status.is.null,status.neq.archived");
  if (profile.role === "admin" && club) query = query.eq("club_id", club);
  return query.range(from, to);
  };

  const horses = await fetchAllPages<any>(horsesPage);

  const isAdmin = profile.role === "admin";

  const tests = horses.length
    ? await fetchAllPages<any>((from, to) => {
        let tq = supabase.from("horse_tests").select("horse_id, test_date, expires_on, result").order("id", { ascending: true });
        tq = applyClubScope(tq, profile, clubId);
        if (profile.role === "admin" && club) tq = tq.eq("club_id", club);
        return tq.range(from, to);
      })
    : [];
  const latest = latestByHorse(tests);
  const inscritos = await currentInscritos();
  const today = todayISO();
  const in30 = addDaysISO(30);

  const sort = sp.sort ?? "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";
  const COGGINS_RANK = ["positive", "expired", "none", "expiring", "valid"];
  const sortKeys: Record<string, (h: any) => string | number | null> = {
    reg: (h) => h.reg_number,
    name: (h) => h.name,
    club: (h) => h.clubs?.name ?? null,
    chip: (h) => h.microchip,
    sex: (h) => h.sex,
    year: (h) => h.birth_year,
    coggins: (h) => `${COGGINS_RANK.indexOf(cogginsStatus(latest.get(h.id), today, in30))}-${latest.get(h.id)?.expires_on ?? "9999"}`,
    status: (h) => ["active", "inactive", "archived"].indexOf(h.status ?? "active"),
  };
  const sortedHorses = sortRows(horses, sortKeys[sort] ?? sortKeys.name, dir);
  const sortParams = { q, status, club };
  const sortTh = (label: string, col: string) => <SortTh label={label} col={col} sort={sort} dir={dir} basePath="/club/horses" params={sortParams} />;

  return (
    <div className={page}>
      <PageHeader
        title="Caballos"
        subtitle={`${horses?.length ?? 0} ${horses?.length === 1 ? "caballo" : "caballos"}`}
        action={
          <Link href="/club/horses/new" className={primary}>
            + Nuevo caballo
          </Link>
        }
      />

      <form method="get" className="flex flex-wrap items-end gap-3">
        {sp.sort ? <input type="hidden" name="sort" value={sort} /> : null}
        {sp.sort ? <input type="hidden" name="dir" value={dir} /> : null}
        <input name="q" placeholder="Buscar nombre, C#### o chip…" defaultValue={q} className={input + " w-56"} />
        <select name="status" defaultValue={status} className={input + " w-40"} aria-label="Estatus">
          <option value="">Todos (sin archivados)</option>
          {HORSE_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.value === "archived" ? "Archivados" : s.label}
            </option>
          ))}
        </select>
        {isAdmin ? (
          <select name="club" defaultValue={club} className={input + " w-56"} aria-label="Club">
            <option value="">Todos los clubes</option>
            {clubs.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
        <button type="submit" className={ghost + " py-2"}>
          Filtrar
        </button>
        <Link href="/club/horses" className={ghost + " py-2"}>
          Limpiar
        </Link>
      </form>

      <MergeSelection kind="horse" enabled canMerge={isAdmin}>
      <section className={card}>
        {horses?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th + " w-6"}></th>
                  {sortTh("Reg.", "reg")}
                  {sortTh("Nombre", "name")}
                  {isAdmin ? sortTh("Club", "club") : null}
                  {sortTh("Microchip", "chip")}
                  {sortTh("Sexo", "sex")}
                  {sortTh("Año", "year")}
                  {sortTh("Coggins", "coggins")}
                  {sortTh("Estatus", "status")}
                </tr>
              </thead>
              <tbody>
                {sortedHorses.map((h: any) => (
                  <tr key={h.id} className={tr + " hover:bg-slate-50 dark:hover:bg-slate-800/50"}>
                    <td className={td}>
                      <input type="checkbox" className="accent-blue-600" data-merge-id={h.id} data-merge-reg={h.reg_number ?? ""} data-merge-label={`${h.name}${h.reg_number ? ` (${h.reg_number})` : ""}${h.clubs?.name ? ` · ${h.clubs.name}` : ""}`} />
                    </td>
                    <td className={td + " " + regTag}>{h.reg_number ?? "—"}</td>
                    <td className={td}>
                      <Link href={`/club/horses/${h.id}`} className={rowLink}>
                        {h.name}
                      </Link>
                      {inscritos.horses.has(h.id) ? <span className="ml-2"><InscritoBadge year={inscritos.year} /></span> : null}
                    </td>
                    {isAdmin ? <td className={td}>{h.clubs?.name ?? "—"}</td> : null}
                    <td className={td + " font-mono text-xs text-slate-600 dark:text-slate-300"}>{h.microchip ?? "—"}</td>
                    <td className={td}>{h.sex ?? "—"}</td>
                    <td className={td}>{h.birth_year ?? "—"}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <TestBadge status={cogginsStatus(latest.get(h.id), today, in30)} />
                        {latest.get(h.id) ? <span className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{fmtDate(latest.get(h.id)!.expires_on)}</span> : null}
                      </div>
                    </td>
                    <td className={td}>
                      <StatusBadge status={h.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={muted}>No hay caballos.</p>
        )}
      </section>
      </MergeSelection>
    </div>
  );
}
