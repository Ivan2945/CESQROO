import MergeSelection from "../MergeSelection";
import { currentInscritos } from "@/lib/memberships/inscritos";
import { byName, riderName } from "@/lib/names";
import Link from "next/link";
import { InscritoBadge, NoClub, PageHeader, StatusBadge, card, ghost, input, muted, page, primary, regTag, rowLink, td, th, thead, tr } from "../ui";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";

type SearchParams = {
  q?: string;  status?: string;  club?: string;};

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
    .order("last_name", { ascending: true });

  query = applyClubScope(query, profile, clubId);

  if (q) {
    query = query.or(
      `first_name.ilike.%${q}%,last_name.ilike.%${q}%,full_name.ilike.%${q}%,reg_number.ilike.%${q}%`
    );
  }

  if (status) query = query.eq("status", status);
  if (profile.role === "admin" && club) query = query.eq("club_id", club);

  const { data: riders, error } = await query;
  if (error) throw new Error(error.message);
  const inscritos = await currentInscritos();

  const isAdmin = profile.role === "admin";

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
        <input name="q" placeholder="Buscar nombre o J####…" defaultValue={q} className={input + " w-56"} />
        <select name="status" defaultValue={status} className={input + " w-40"}>
          <option value="">Todos los estatus</option>
          <option value="active">Activo</option>
          <option value="inactive">Inactivo</option>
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

      <MergeSelection kind="rider" enabled={isAdmin}>
      <section className={card}>
        {riders?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  {isAdmin ? <th className={th + " w-6"}></th> : null}
                  <th className={th}>Reg.</th>
                  <th className={th}>Nombre</th>
                  {isAdmin ? <th className={th}>Club</th> : null}
                  <th className={th}>Correo</th>
                  <th className={th}>Estatus</th>
                </tr>
              </thead>
              <tbody>
                {[...riders].sort(byName(riderName)).map((r: any) => (
                  <tr key={r.id} className={tr + " hover:bg-slate-50 dark:hover:bg-slate-800/50"}>
                    {isAdmin ? (
                      <td className={td}>
                        <input type="checkbox" className="accent-blue-600" data-merge-id={r.id} data-merge-reg={r.reg_number ?? ""} data-merge-label={`${riderName(r)}${r.reg_number ? ` (${r.reg_number})` : ""}${r.clubs?.name ? ` · ${r.clubs.name}` : ""}`} />
                      </td>
                    ) : null}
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
