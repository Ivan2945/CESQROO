import { supabaseAdmin } from "@/lib/supabase/admin";

export type LedgerRow = {
  club_id: string;
  amount_due_mxn: number;
  amount_paid_mxn: number;
  balance_owed_mxn: number;
};

export type PaymentRow = {
  id: string;
  club_id: string;
  season_id: string | null;
  amount: number;
  paid_on: string | null;
  method: string | null;
  reference: string | null;
  note: string | null;
  payer_rider_id: string | null;
  created_at: string | null;
};

export async function getSeasonLedger(seasonId: string, clubId: string | null): Promise<LedgerRow[]> {
  let q = supabaseAdmin
    .from("v_club_membership_ledger")
    .select("club_id, amount_due_mxn, amount_paid_mxn, balance_owed_mxn")
    .eq("season_id", seasonId);
  if (clubId) q = q.eq("club_id", clubId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    club_id: r.club_id as string,
    amount_due_mxn: Number(r.amount_due_mxn ?? 0),
    amount_paid_mxn: Number(r.amount_paid_mxn ?? 0),
    balance_owed_mxn: Number(r.balance_owed_mxn ?? 0),
  }));
}

export async function getPayments(seasonId: string | null, clubId: string | null): Promise<PaymentRow[]> {
  let q = supabaseAdmin
    .from("payments")
    .select("id, club_id, season_id, amount, paid_on, method, reference, note, payer_rider_id, created_at")
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false });
  q = seasonId ? q.eq("season_id", seasonId) : q.is("season_id", null);
  if (clubId) q = q.eq("club_id", clubId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({ ...(p as PaymentRow), amount: Number(p.amount ?? 0) }));
}
