import Link from "next/link";
import { NoClub, PageHeader, StatusBadge, card, ghost, input, muted, page, primary, rowLink, td, th, thead, tr } from "../ui";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";

type SearchParams = {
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

  let query = supabase
    .from("horses")
    .select(
      `
      id,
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
    .order("name", { ascending: true });

  query = applyClubScope(query, profile, clubId);

  if (q) query = query.ilike("name", `%${q}%`);
  if (status) query = query.eq("status", status);
  if (profile.role === "admin" && club) query = query.eq("club_id", club);

  const { data: horses, error } = await query;
  if (error) throw new Error(error.message);

  const isAdmin = profile.role === "admin";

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
        <input name="q" placeholder="Buscar nombre…" defaultValue={q} className={input + " w-56"} />
        <select name="status" defaultValue={status} className={input + " w-40"} aria-label="Estatus">
          <option value="">Todos los estatus</option>
          <option value="active">Activo</option>
          <option value="inactive">Inactivo</option>
          <option value="retired">Retirado</option>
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

      <section className={card}>
        {horses?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>Nombre</th>
                  {isAdmin ? <th className={th}>Club</th> : null}
                  <th className={th}>Microchip</th>
                  <th className={th}>Sexo</th>
                  <th className={th}>Año</th>
                  <th className={th}>Estatus</th>
                </tr>
              </thead>
              <tbody>
                {horses.map((h: any) => (
                  <tr key={h.id} className={tr + " hover:bg-slate-50 dark:hover:bg-slate-800/50"}>
                    <td className={td}>
                      <Link href={`/club/horses/${h.id}`} className={rowLink}>
                        {h.name}
                      </Link>
                    </td>
                    {isAdmin ? <td className={td}>{h.clubs?.name ?? "—"}</td> : null}
                    <td className={td + " font-mono text-xs text-slate-600 dark:text-slate-300"}>{h.microchip ?? "—"}</td>
                    <td className={td}>{h.sex ?? "—"}</td>
                    <td className={td}>{h.birth_year ?? "—"}</td>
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
    </div>
  );
}
