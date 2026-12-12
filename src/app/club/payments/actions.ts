"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";

function getText(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function getMoney(fd: FormData, key: string) {
  const s = getText(fd, key).replace(/\s+/g, "").replace(/\$/g, "").replace(/MXN/gi, "").replace(/,/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export async function createPaymentAction(formData: FormData) {
  const { isAdmin } = await requireClubAdmin();
  if (!isAdmin) redirect("/club/payments");

  const club_id = getText(formData, "club_id");
  const season_id = getText(formData, "season_id");
  const amount = getMoney(formData, "amount");

  if (!club_id) throw new Error("Elige un club.");
  if (!season_id) throw new Error("Elige una temporada.");
  if (!amount || amount <= 0) throw new Error("El monto debe ser mayor a 0.");

  const { error } = await supabaseAdmin.from("payments").insert({
    club_id,
    season_id,
    payer_rider_id: getText(formData, "payer_rider_id") || null,
    amount: Math.round(amount * 100) / 100,
    paid_on: getText(formData, "paid_on") || undefined,
    method: getText(formData, "method") || null,
    reference: getText(formData, "reference") || null,
    note: getText(formData, "note") || null,
  });
  if (error) throw new Error(error.message);

  revalidatePath("/club/payments");
}
