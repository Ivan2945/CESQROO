import MergeSelection from "../MergeSelection";
import { SortTh, sortRows, type SortDir } from "../SortTh";
import { currentInscritos } from "@/lib/memberships/inscritos";
import { byName, riderName } from "@/lib/names";
import Link from "next/link";
import { InscritoBadge, NoClub, PageHeader, StatusBadge, card, ghost, input, muted, page, primary, regTag, rowLink, td, th, thead, tr } from "../ui";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { fetchAllPages } from "@/lib/db/fetchAllPages";
import { RIDER_STATUSES } from "@/lib/recordStatus";

type SearchParams = {
  q?: string;
  status?: string;
  club?: string;
  sort?: string;
  dir?: string;
};

export default async function RidersPage({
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

  const ridersPage = (from: number, to: number) => {
  let query = supabase
    .from("riders")
    .select(
      `
      id,
      reg_number,
      first_name,
      last_name,
      full_name,
      email,
      status,
      created_at,
      club_id,
      clubs:club_id (
        id,
        name
      )
    `
    )
    .order("last_name", { ascending: true })
    .order("id", { ascending: true });

  query = applyClubScope(query, profile, clubId);

  if (q) {
    query = query.or(
      `first_name.ilike.%${q}%,last_name.ilike.%${q}%,full_name.ilike.%${q}%,reg_number.ilike.%${q}%`
    );
  }

  if (status) query = query.eq("status", status);
  else query = query.or("status.is.null,status.neq.archived");
  if (profile.role === "admin" && club) query = query.eq("club_id", club);
  return query.range(from, to);
  };

  const riders = await fetchAllPages<any>(ridersPage);
  const inscritos = await currentInscritos();

  const isAdmin = profile.role === "admin";

  const sort = sp.sort ?? "name";
  const dir: SortDir = sp.dir === "desc" ? "desc" : "asc";
  const sortKeys: Record<string, (r: any) => string | number | null> = {
    reg: (r) => r.reg_number,
    club: (r) => r.clubs?.name ?? null,
    email: (r) => r.email,
    status: (r) => ["active", "inactive", "archived"].indexOf(r.status ?? "active"),
  };
  const sortedRiders = sort in sortKeys
    ? sortRows(riders, sortKeys[sort], dir)
    : dir === "desc"
      ? [...riders].sort(byName(riderName)).reverse()
      : [...riders].sort(byName(riderName));
  const sortParams = { q, status, club };
  const sortTh = (label: string, col: string) => <SortTh label={label} col={col} sort={sort} dir={dir} basePath="/club/riders" params={sortParams} />;

  return (
    <div className={page}>
      <PageHeader
        title="Jinetes"
        subtitle={`${riders?.length ?? 0} ${riders?.length === 1 ? "jinete" : "jinetes"}`}
        action={
          <Link href="/club/riders/new" className={primary}>
            + Nuevo jinete
          </Link>
        }
      />

      <form method="get" className="flex flex-wrap items-end gap-3">
        {sp.sort ? <input type="hidden" name="sort" value={sort} /> : null}
        {sp.sort ? <input type="hidden" name="dir" value={dir} /> : null}
        <input name="q" placeholder="Buscar nombre o J####…" defaultValue={q} className={input + " w-56"} />
        <select name="status" defaultValue={status} className={input + " w-40"}>
          <option value="">Todos (sin archivados)</option>
          {RIDER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.value === "archived" ? "Archivados" : s.label}
            </option>
          ))}
        </select>
        {isAdmin ? (
          <select name="club" defaultValue={club} className={input + " w-56"}>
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
        <Link href="/club/riders" className={ghost + " py-2"}>
          Limpiar
        </Link>
      </form>

      <MergeSelection kind="rider" enabled canMerge={isAdmin}>
      <section className={card}>
        {riders?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th + " w-6"}></th>
                  {sortTh("Reg.", "reg")}
                  {sortTh("Nombre", "name")}
                  {isAdmin ? sortTh("Club", "club") : null}
                  {sortTh("Correo", "email")}
                  {sortTh("Estatus", "status")}
                </tr>
              </thead>
              <tbody>
                {sortedRiders.map((r: any) => (
                  <tr key={r.id} className={tr + " hover:bg-slate-50 dark:hover:bg-slate-800/50"}>
                    <td className={td}>
                      <input type="checkbox" className="accent-blue-600" data-merge-id={r.id} data-merge-reg={r.reg_number ?? ""} data-merge-label={`${riderName(r)}${r.reg_number ? ` (${r.reg_number})` : ""}${r.clubs?.name ? ` · ${r.clubs.name}` : ""}`} />
                    </td>
                    <td className={td + " " + regTag}>{r.reg_number ?? "—"}</td>
                    <td className={td}>
                      <Link href={`/club/riders/${r.id}`} className={rowLink}>
                        {riderName(r)}
                      </Link>
                      {inscritos.riders.has(r.id) ? <span className="ml-2"><InscritoBadge year={inscritos.year} /></span> : null}
                    </td>
                    {isAdmin ? <td className={td}>{r.clubs?.name ?? "—"}</td> : null}
                    <td className={td + " text-slate-600 dark:text-slate-300"}>{r.email ?? "—"}</td>
                    <td className={td}>
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={muted}>No hay jinetes.</p>
        )}
      </section>
      </MergeSelection>
    </div>
  );
}
