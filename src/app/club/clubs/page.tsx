import { requireAdmin } from "@/lib/auth/requireAdmin";
import { supabaseServer } from "@/lib/supabaseServer";
import Link from "next/link";
import { PageHeader, card, muted, page, rowLink, td, th, thead, tr } from "../ui";
import AdminQuickCreate from "./AdminQuickCreate";
import { createClubAction } from "./actions";
import { createRiderActionState } from "../riders/actions";
import { createHorseActionState } from "../horses/actions";
import { createHorseTestActionState } from "../horses/tests-actions";

type ClubStat = {
  id: string;
  name: string;
  riders: number;
  horses: number;
  pairs: number;
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminClubsPage() {
  await requireAdmin();

  const supabase = await supabaseServer();

  const { data, error } = await supabase
    .from("clubs")
    .select("id, name, slug")
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  const clubsRaw = data ?? [];

  const stats: ClubStat[] = await Promise.all(
    clubsRaw.map(async (club) => {
      const [{ count: ridersCount, error: ridersError }, { count: horsesCount, error: horsesError }, pairsRes] =
        await Promise.all([
          supabase
            .from("riders")
            .select("*", { count: "exact", head: true })
            .eq("club_id", club.id),

          supabase
            .from("horses")
            .select("*", { count: "exact", head: true })
            .eq("club_id", club.id),

          supabase.rpc("count_club_pairs", { club_uuid: club.id }),
        ]);

      if (ridersError) {
        throw new Error(
          `Failed to load riders for club "${club.name}": ${ridersError.message}`
        );
      }

      if (horsesError) {
        throw new Error(
          `Failed to load horses for club "${club.name}": ${horsesError.message}`
        );
      }

      if (pairsRes.error) {
        throw new Error(
          `Failed to load pairs for club "${club.name}": ${pairsRes.error.message}`
        );
      }

      return {
        id: club.id,
        name: club.name,
        riders: ridersCount ?? 0,
        horses: horsesCount ?? 0,
        pairs: Number(pairsRes.data ?? 0),
      };
    })
  );

  const totals = stats.reduce(
    (acc, club) => {
      acc.riders += club.riders;
      acc.horses += club.horses;
      acc.pairs += club.pairs;
      return acc;
    },
    { riders: 0, horses: 0, pairs: 0 }
  );

  return (
    <div className={page}>
      <PageHeader title="Clubes" subtitle={`${stats.length} clubes registrados`} />

      <AdminQuickCreate
        clubs={clubsRaw}
        createClubAction={createClubAction}
        createRiderAction={createRiderActionState}
        createHorseAction={createHorseActionState}
        createHorseTestAction={createHorseTestActionState}
      />

      <section className={card}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className={thead}>
                <th className={th}>Club</th>
                <th className={th + " text-right"}>Jinetes</th>
                <th className={th + " text-right"}>Caballos</th>
                <th className={th + " text-right"}>Binomios</th>
              </tr>
            </thead>
            <tbody>
              {stats.length === 0 ? (
                <tr>
                  <td colSpan={4} className={td + " " + muted}>
                    No hay clubes.
                  </td>
                </tr>
              ) : (
                stats.map((club) => (
                  <tr key={club.id} className={tr + " hover:bg-slate-50 dark:hover:bg-slate-800/50"}>
                    <td className={td}>
                      <Link href={`/club/riders?club=${club.id}`} className={rowLink}>
                        {club.name}
                      </Link>
                    </td>
                    <td className={td + " text-right tabular-nums"}>{club.riders}</td>
                    <td className={td + " text-right tabular-nums"}>{club.horses}</td>
                    <td className={td + " text-right tabular-nums"}>{club.pairs}</td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-bold dark:border-slate-600">
                <td className={td}>Total</td>
                <td className={td + " text-right tabular-nums"}>{totals.riders}</td>
                <td className={td + " text-right tabular-nums"}>{totals.horses}</td>
                <td className={td + " text-right tabular-nums"}>{totals.pairs}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
