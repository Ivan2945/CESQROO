import Link from "next/link";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getSeasons } from "@/lib/memberships/data";
import { getPayments, getSeasonLedger } from "@/lib/memberships/ledger";
import { createPaymentAction } from "./actions";
import PaymentFormClient from "./PaymentFormClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SearchParams = { season?: string; club?: string };

const money = (n: number) =>
  `$${Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const card = "rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900";
const th = "py-2 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400";
const td = "py-2 pr-3 text-sm text-slate-800 dark:text-slate-200";

export default async function ClubPaymentsPage({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const { isAdmin, clubId } = await requireClubAdmin();
  const sp = (await searchParams) ?? {};

  const seasons = await getSeasons();
  const legacy = sp.season === "anterior";
  const season = legacy
    ? null
    : seasons.find((s) => s.id === sp.season) ?? seasons.find((s) => s.registration_open) ?? seasons[0] ?? null;

  const { data: clubRows } = await supabaseAdmin.from("clubs").select("id, name").order("name");
  const clubs = (clubRows ?? []) as { id: string; name: string }[];
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));

  const activeClub = isAdmin ? sp.club || null : clubId;

  const ledger = season ? await getSeasonLedger(season.id, activeClub) : [];
  const payments = await getPayments(season?.id ?? null, activeClub);

  const totals = ledger.reduce(
    (a, r) => ({ due: a.due + r.amount_due_mxn, paid: a.paid + r.amount_paid_mxn, owed: a.owed + r.balance_owed_mxn }),
    { due: 0, paid: 0, owed: 0 }
  );

  const { data: riders } = isAdmin
    ? await supabaseAdmin.from("riders").select("id, club_id, first_name, last_name, full_name, status")
    : { data: [] };

  const qs = (patch: Partial<Record<"season" | "club", string | null>>) => {
    const p = new URLSearchParams();
    const seasonParam = "season" in patch ? patch.season : sp.season;
    const clubParam = "club" in patch ? patch.club : sp.club;
    if (seasonParam) p.set("season", seasonParam);
    if (isAdmin && clubParam) p.set("club", clubParam);
    const s = p.toString();
    return s ? `/club/payments?${s}` : "/club/payments";
  };

  const tab = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm font-semibold ${
      active
        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
        : "border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
    }`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Pagos de membresía</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Cuotas de membresía al circuito por temporada. Los pagos de concursos se llevan por separado.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {seasons.map((s) => (
          <Link key={s.id} href={qs({ season: s.id })} className={tab(!legacy && season?.id === s.id)}>
            {s.series_name} {s.season}
          </Link>
        ))}
        <Link href={qs({ season: "anterior" })} className={tab(legacy)}>
          Anteriores
        </Link>
        {isAdmin && (
          <form action="/club/payments" className="ml-auto flex items-center gap-2">
            {sp.season && <input type="hidden" name="season" value={sp.season} />}
            <select
              name="club"
              defaultValue={sp.club ?? ""}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Todos los clubs</option>
              {clubs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button className="rounded-lg border border-slate-300 px-3 py-1 text-sm font-semibold text-slate-700 dark:border-slate-600 dark:text-slate-200">
              Filtrar
            </button>
          </form>
        )}
      </div>

      {season && (
        <section className="grid gap-3 sm:grid-cols-3">
          <div className={card}>
            <div className="text-xs uppercase text-slate-500 dark:text-slate-400">Cuota</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white">{money(totals.due)}</div>
          </div>
          <div className={card}>
            <div className="text-xs uppercase text-slate-500 dark:text-slate-400">Pagado</div>
            <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400">{money(totals.paid)}</div>
          </div>
          <div className={card}>
            <div className="text-xs uppercase text-slate-500 dark:text-slate-400">Saldo</div>
            <div className={`text-xl font-bold ${totals.owed > 0 ? "text-red-600 dark:text-red-400" : "text-slate-900 dark:text-white"}`}>
              {money(totals.owed)}
            </div>
            {season.payment_deadline && (
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Fecha límite: {season.payment_deadline}</div>
            )}
          </div>
        </section>
      )}

      {isAdmin && season && !activeClub && (
        <section className={card}>
          <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">Estados de cuenta por club</h3>
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Club</th>
                <th className={`${th} text-right`}>Cuota</th>
                <th className={`${th} text-right`}>Pagado</th>
                <th className={`${th} text-right`}>Saldo</th>
              </tr>
            </thead>
            <tbody>
              {ledger
                .slice()
                .sort((a, b) => (clubName.get(a.club_id) ?? "").localeCompare(clubName.get(b.club_id) ?? "", "es"))
                .map((r) => (
                  <tr key={r.club_id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className={td}>
                      <Link href={qs({ club: r.club_id })} className="hover:text-blue-600 dark:hover:text-blue-400">
                        {clubName.get(r.club_id) ?? r.club_id}
                      </Link>
                    </td>
                    <td className={`${td} text-right`}>{money(r.amount_due_mxn)}</td>
                    <td className={`${td} text-right`}>{money(r.amount_paid_mxn)}</td>
                    <td className={`${td} text-right font-semibold`}>{money(r.balance_owed_mxn)}</td>
                  </tr>
                ))}
              {!ledger.length && (
                <tr>
                  <td colSpan={4} className={`${td} text-slate-500 dark:text-slate-400`}>
                    Sin membresías ni pagos esta temporada.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      <section className={card}>
        <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">
          Historial de pagos{legacy ? " (temporadas anteriores)" : ""}
        </h3>
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Fecha</th>
              {isAdmin && <th className={th}>Club</th>}
              <th className={`${th} text-right`}>Monto</th>
              <th className={th}>Forma de pago</th>
              <th className={th}>Recibo / ref</th>
              <th className={th}>Nota</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className={td}>{p.paid_on ?? ""}</td>
                {isAdmin && <td className={td}>{clubName.get(p.club_id) ?? ""}</td>}
                <td className={`${td} text-right`}>{money(p.amount)}</td>
                <td className={td}>{p.method ?? ""}</td>
                <td className={td}>{p.reference ?? ""}</td>
                <td className={td}>{p.note ?? ""}</td>
              </tr>
            ))}
            {!payments.length && (
              <tr>
                <td colSpan={isAdmin ? 6 : 5} className={`${td} text-slate-500 dark:text-slate-400`}>
                  Sin pagos registrados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {isAdmin && seasons.length > 0 && (
        <section className={card}>
          <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Registrar pago</h3>
          <PaymentFormClient
            clubs={clubs}
            riders={(riders ?? []) as { id: string; club_id: string; first_name: string | null; last_name: string | null; full_name: string | null; status?: string | null }[]}
            seasons={seasons.map((s) => ({ id: s.id, label: `${s.series_name} ${s.season}` }))}
            seasonId={season?.id ?? null}
            clubId={activeClub}
            action={createPaymentAction}
          />
        </section>
      )}
    </div>
  );
}
