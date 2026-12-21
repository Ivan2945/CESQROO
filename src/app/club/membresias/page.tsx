import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getClubRoster, getMemberships, getSeasons } from "@/lib/memberships/data";
import MembershipsClient from "./MembershipsClient";
import { addDaysISO, cogginsStatus, latestByHorse, todayISO, type TestStatus } from "../ui";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SearchParams = { season?: string; club?: string };

export default async function MembershipsPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const { profile, clubId } = await requireClubAdmin();
  const isAdmin = profile.role === "admin";
  const sp = (await searchParams) ?? {};

  const seasons = await getSeasons();
  const season = seasons.find((s) => s.id === sp.season) ?? seasons.find((s) => s.registration_open) ?? seasons[0] ?? null;

  const [{ data: clubs }, { data: series }] = isAdmin
    ? await Promise.all([
        supabaseAdmin.from("clubs").select("id, name").eq("kind", "circuito").is("archived_at", null).order("name"),
        supabaseAdmin.from("series").select("id, name").order("name"),
      ])
    : [{ data: [] }, { data: [] }];

  const activeClubId = isAdmin ? (sp.club || null) : clubId;

  const memberships = season ? await getMemberships(season.id, activeClubId) : [];
  const roster = activeClubId ? await getClubRoster(activeClubId) : { riders: [], horses: [], links: {} };

  const coggins: Record<string, TestStatus> = {};
  if (activeClubId) {
    const { data: tests } = await supabaseAdmin.from("horse_tests").select("horse_id, test_date, expires_on, result").eq("club_id", activeClubId);
    const latest = latestByHorse((tests ?? []) as { horse_id: string; test_date: string; expires_on: string; result: string | null }[]);
    const today = todayISO();
    const in30 = addDaysISO(30);
    for (const h of roster.horses) coggins[h.id] = cogginsStatus(latest.get(h.id), today, in30);
  }

  return (
    <MembershipsClient
      isAdmin={isAdmin}
      seasons={seasons}
      season={season}
      clubs={(clubs ?? []) as { id: string; name: string }[]}
      series={(series ?? []) as { id: string; name: string }[]}
      clubId={activeClubId}
      memberships={memberships}
      roster={roster}
      coggins={coggins}
    />
  );
}
