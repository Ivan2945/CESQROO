import { requireAdmin } from "@/lib/auth/requireAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { riderName, byName } from "@/lib/names";
import ReviewClient, { type ReviewItem, type Option } from "./ReviewClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function all<T>(table: string, cols: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from(table).select(cols).range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

type Raw = {
  id: string;
  kind: "club" | "rider" | "horse";
  show_id: string;
  target_id: string | null;
  club_id: string | null;
  reason: "new" | "approx" | "other_club" | "ambiguous";
  typed_name: string;
  candidates: { id: string; name: string }[] | null;
  created_record: boolean;
  created_at: string;
};

export default async function PorRevisarPage() {
  await requireAdmin();

  const { data: rawReviews, error } = await supabaseAdmin
    .from("catalog_review")
    .select("id, kind, show_id, target_id, club_id, reason, typed_name, candidates, created_record, created_at")
    .is("resolved_at", null)
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error) throw new Error(error.message);
  const reviews = (rawReviews ?? []) as Raw[];

  const [clubs, riders, horses] = await Promise.all([
    all<{ id: string; name: string; kind: string | null }>("clubs", "id, name, kind"),
    all<{ id: string; club_id: string; reg_number: string | null; full_name: string | null; first_name: string | null; last_name: string | null }>(
      "riders",
      "id, club_id, reg_number, full_name, first_name, last_name"
    ),
    all<{ id: string; club_id: string; reg_number: string | null; name: string }>("horses", "id, club_id, reg_number, name"),
  ]);

  const clubName = new Map(clubs.map((c) => [c.id, c.name]));
  const label = (name: string, reg: string | null, club: string | null) => [name, reg, club ? clubName.get(club) : null].filter(Boolean).join(" · ");

  const riderOpt = new Map(riders.map((r) => [r.id, { id: r.id, label: label(riderName(r), r.reg_number, r.club_id), club: r.club_id }]));
  const horseOpt = new Map(horses.map((h) => [h.id, { id: h.id, label: label(h.name, h.reg_number, h.club_id), club: h.club_id }]));
  const clubOpt = new Map(clubs.map((c) => [c.id, { id: c.id, label: `${c.name}${c.kind === "visitante" ? " (visitante)" : ""}`, club: c.id }]));

  const items: ReviewItem[] = reviews.map((r) => {
    const map = r.kind === "rider" ? riderOpt : r.kind === "horse" ? horseOpt : clubOpt;
    return {
      id: r.id,
      kind: r.kind,
      reason: r.reason,
      typed: r.typed_name,
      clubId: r.club_id,
      clubName: r.kind === "club" ? null : r.club_id ? clubName.get(r.club_id) ?? null : null,
      target: r.target_id ? map.get(r.target_id)?.label ?? null : null,
      targetId: r.target_id,
      createdRecord: r.created_record,
      candidates: (r.candidates ?? []).map((c) => c.id).filter((id) => map.has(id)),
    };
  });

  const sortLabel = byName((o: Option) => o.label);
  const optionsByClub = (src: Map<string, { id: string; label: string; club: string | null }>) => {
    const out: Record<string, Option[]> = {};
    for (const o of src.values()) if (o.club) (out[o.club] ??= []).push({ id: o.id, label: o.label });
    for (const k of Object.keys(out)) out[k].sort(sortLabel);
    return out;
  };

  const labels: Record<string, string> = {};
  for (const it of items) for (const c of it.candidates) {
    const map = it.kind === "rider" ? riderOpt : it.kind === "horse" ? horseOpt : clubOpt;
    labels[c] = map.get(c)?.label ?? c;
  }

  return (
    <ReviewClient
      items={items}
      riderOptions={optionsByClub(riderOpt)}
      horseOptions={optionsByClub(horseOpt)}
      clubOptions={[...clubOpt.values()].map((o) => ({ id: o.id, label: o.label })).sort(sortLabel)}
      labels={labels}
    />
  );
}
