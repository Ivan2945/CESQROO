import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import TransferButtons from "./TransferButtons";
import { card, muted, rowLink, sectionTitle } from "./ui";

type Transfer = {
  id: string;
  kind: "horse" | "rider";
  record_id: string;
  record_name: string | null;
  from_club_id: string;
  to_club_id: string;
  move_horses: boolean;
  requested_at: string;
};

export default async function TransfersPanel({ clubId, isAdmin }: { clubId: string | null; isAdmin: boolean }) {
  let q = supabaseAdmin.from("club_transfers").select("*").eq("status", "pending").order("requested_at", { ascending: true });
  if (!isAdmin && clubId) q = q.or(`from_club_id.eq.${clubId},to_club_id.eq.${clubId}`);
  const { data, error } = await q;
  if (error || !data?.length) return null;
  const rows = data as Transfer[];

  const clubIds = [...new Set(rows.flatMap((t) => [t.from_club_id, t.to_club_id]))];
  const { data: clubs } = await supabaseAdmin.from("clubs").select("id, name").in("id", clubIds);
  const clubName = new Map((clubs ?? []).map((c) => [c.id as string, c.name as string]));

  const incoming = rows.filter((t) => isAdmin || t.to_club_id === clubId);
  const outgoing = rows.filter((t) => !isAdmin && t.from_club_id === clubId);

  const item = (t: Transfer, mode: "in" | "out") => {
    const what = t.kind === "horse" ? "Caballo" : "Jinete";
    const href = t.kind === "horse" ? `/club/horses/${t.record_id}` : `/club/riders/${t.record_id}`;
    const name = t.record_name || what;
    return (
      <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
        <div className="min-w-0 text-sm">
          <div>
            <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{what}</span>{" "}
            {isAdmin || mode === "out" ? (
              <Link href={href} className={rowLink}>
                {name}
              </Link>
            ) : (
              <span className="font-semibold">{name}</span>
            )}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {clubName.get(t.from_club_id) ?? "—"} → {clubName.get(t.to_club_id) ?? "—"}
            {t.kind === "rider" && t.move_horses ? " · incluye sus caballos" : ""}
          </div>
        </div>
        <TransferButtons id={t.id} label={name} canDecide={mode === "in"} canCancel={isAdmin || mode === "out"} />
      </li>
    );
  };

  return (
    <section className={card}>
      <h2 className={sectionTitle + " mb-1"}>Transferencias pendientes</h2>
      <p className={muted + " mb-2"}>
        {isAdmin ? "Solicitudes entre clubes esperando respuesta." : "Solicitudes de cambio de club que involucran a su club."}
      </p>
      {incoming.length ? (
        <>
          {!isAdmin ? <h3 className="mt-2 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Para su club</h3> : null}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{incoming.map((t) => item(t, "in"))}</ul>
        </>
      ) : null}
      {outgoing.length ? (
        <>
          <h3 className="mt-3 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Enviadas por su club</h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{outgoing.map((t) => item(t, "out"))}</ul>
        </>
      ) : null}
    </section>
  );
}
