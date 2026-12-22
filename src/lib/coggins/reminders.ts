import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { addDaysISO, latestByHorse, todayISO } from "@/lib/coggins/status";
import { isTracked } from "@/lib/recordStatus";

export type ReminderHorse = { name: string; reg: string | null; expires: string; days: number };
export type ClubReminder = {
  clubId: string;
  clubName: string;
  recipients: string[];
  expired: ReminderHorse[];
  expiring: ReminderHorse[];
};

const WINDOW_DAYS = 30;

function fmt(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

export async function all<T>(table: string, cols: string, eq?: [string, string]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabaseAdmin.from(table).select(cols).range(from, from + 999);
    if (eq) q = q.eq(eq[0], eq[1]);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function emailsByUserId() {
  const map = new Map<string, string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    for (const u of data.users) if (u.email) map.set(u.id, u.email.toLowerCase());
    if (data.users.length < 1000) break;
  }
  return map;
}

export async function buildReminders(onlyClubId?: string | null): Promise<ClubReminder[]> {
  const [clubs, horses, tests, profiles, emails] = await Promise.all([
    all<{ id: string; name: string; email: string | null; kind: string | null; archived_at: string | null }>("clubs", "id, name, email, kind, archived_at"),
    all<{ id: string; club_id: string; name: string; reg_number: string | null; status: string | null }>("horses", "id, club_id, name, reg_number, status"),
    all<{ horse_id: string; test_date: string; expires_on: string; result: string | null }>("horse_tests", "horse_id, test_date, expires_on, result"),
    all<{ user_id: string; club_id: string | null; role: string }>("profiles", "user_id, club_id, role"),
    emailsByUserId(),
  ]);

  const today = todayISO();
  const limit = addDaysISO(WINDOW_DAYS);
  const latest = latestByHorse(tests);

  const out: ClubReminder[] = [];
  for (const c of clubs) {
    if ((c.kind ?? "circuito") !== "circuito" || c.archived_at) continue;
    if (onlyClubId && c.id !== onlyClubId) continue;

    const expired: ReminderHorse[] = [];
    const expiring: ReminderHorse[] = [];
    for (const h of horses) {
      if (h.club_id !== c.id || !isTracked(h.status)) continue;
      const t = latest.get(h.id);
      if (!t || (t.result ?? "").toUpperCase().startsWith("POSITIV")) continue;
      const row = { name: h.name, reg: h.reg_number, expires: t.expires_on, days: daysBetween(today, t.expires_on) };
      if (t.expires_on < today) expired.push(row);
      else if (t.expires_on <= limit) expiring.push(row);
    }
    if (!expired.length && !expiring.length) continue;

    const recipients = new Set<string>();
    for (const p of profiles) if (p.club_id === c.id && p.role === "club_admin" && emails.get(p.user_id)) recipients.add(emails.get(p.user_id)!);
    if (c.email?.trim()) recipients.add(c.email.trim().toLowerCase());

    expired.sort((a, b) => a.expires.localeCompare(b.expires));
    expiring.sort((a, b) => a.expires.localeCompare(b.expires));
    out.push({ clubId: c.id, clubName: c.name, recipients: [...recipients], expired, expiring });
  }
  return out.sort((a, b) => a.clubName.localeCompare(b.clubName, "es"));
}

function table(rows: ReminderHorse[], kind: "expired" | "expiring") {
  const color = kind === "expired" ? "#b91c1c" : "#b45309";
  const body = rows
    .map(
      (r) => `<tr>
  <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:600">${esc(r.name)}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;color:#64748b">${esc(r.reg ?? "")}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0">${fmt(r.expires)}</td>
  <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:${color};font-weight:600">${
    kind === "expired" ? `hace ${-r.days} día${r.days === -1 ? "" : "s"}` : r.days === 0 ? "hoy" : `en ${r.days} día${r.days === 1 ? "" : "s"}`
  }</td>
</tr>`
    )
    .join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px">
<thead><tr style="text-align:left;color:#64748b;font-size:12px;text-transform:uppercase">
<th style="padding:6px 10px">Caballo</th><th style="padding:6px 10px">Reg.</th><th style="padding:6px 10px">Vence</th><th style="padding:6px 10px"></th>
</tr></thead><tbody>${body}</tbody></table>`;
}

export function renderReminder(r: ClubReminder) {
  const url = `${(process.env.CLUB_APP_URL || "https://club.cesqroo.com").replace(/\/$/, "")}/club/tests`;
  const parts: string[] = [];
  if (r.expired.length) parts.push(`${r.expired.length} vencido${r.expired.length === 1 ? "" : "s"}`);
  if (r.expiring.length) parts.push(`${r.expiring.length} por vencer`);
  const subject = `Coggins de ${r.clubName}: ${parts.join(" y ")}`;

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#0f172a">
<h2 style="margin:0 0 4px">Recordatorio de Coggins</h2>
<p style="margin:0 0 16px;color:#475569">${esc(r.clubName)}</p>
<p>Hola,</p>
<p>Según los registros del portal de CESQROO, los siguientes caballos de su club tienen el Coggins (AIE) <b>vencido</b> o <b>por vencer en los próximos ${WINDOW_DAYS} días</b>.</p>
${r.expired.length ? `<h3 style="color:#b91c1c;margin:20px 0 6px">Vencidos (${r.expired.length})</h3>${table(r.expired, "expired")}` : ""}
${r.expiring.length ? `<h3 style="color:#b45309;margin:20px 0 6px">Por vencer (${r.expiring.length})</h3>${table(r.expiring, "expiring")}` : ""}
<p style="margin-top:20px"><b>¿Ya realizaron las nuevas pruebas?</b> Suban el informe de resultados de SENASICA en el portal para actualizar sus caballos; con eso dejarán de aparecer en este recordatorio.</p>
<p><a href="${url}" style="display:inline-block;background:#2563eb;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Actualizar Coggins</a></p>
<p style="color:#64748b;font-size:12px;margin-top:24px">Los caballos sin Coggins vigente pueden inscribirse a los concursos, pero su inscripción queda marcada hasta presentar un Coggins vigente. Este recordatorio se envía el 15 de cada mes; el día 1 se envía el reporte mensual.</p>
</div>`;

  const text = [
    `Recordatorio de Coggins — ${r.clubName}`,
    "",
    ...(r.expired.length ? ["Vencidos:", ...r.expired.map((h) => `- ${h.name}${h.reg ? ` (${h.reg})` : ""}: venció el ${fmt(h.expires)}`), ""] : []),
    ...(r.expiring.length ? ["Por vencer:", ...r.expiring.map((h) => `- ${h.name}${h.reg ? ` (${h.reg})` : ""}: vence el ${fmt(h.expires)}`), ""] : []),
    `¿Ya realizaron las nuevas pruebas? Suban los resultados en ${url}`,
  ].join("\n");

  return { subject, html, text };
}

export type SendSummary = { clubs: number; sent: number; skipped: number; failed: number; details: { club: string; status: string; error?: string }[] };

export async function sendReminders(opts: { trigger: "cron" | "manual"; clubId?: string | null }): Promise<SendSummary> {
  const list = await buildReminders(opts.clubId);
  const bcc = (process.env.REMINDER_BCC ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const summary: SendSummary = { clubs: list.length, sent: 0, skipped: 0, failed: 0, details: [] };

  for (const r of list) {
    if (!r.recipients.length) {
      summary.skipped += 1;
      summary.details.push({ club: r.clubName, status: "sin_destinatarios" });
      await supabaseAdmin.from("coggins_reminder_log").insert({
        club_id: r.clubId,
        trigger: opts.trigger,
        recipients: [],
        expired_count: r.expired.length,
        expiring_count: r.expiring.length,
        status: "sin_destinatarios",
      });
      continue;
    }
    const { subject, html, text } = renderReminder(r);
    const res = await sendEmail({ to: r.recipients, bcc, subject, html, text });
    if (res.ok) summary.sent += 1;
    else summary.failed += 1;
    summary.details.push({ club: r.clubName, status: res.ok ? "enviado" : "error", error: res.ok ? undefined : res.error });
    await supabaseAdmin.from("coggins_reminder_log").insert({
      club_id: r.clubId,
      trigger: opts.trigger,
      recipients: r.recipients,
      expired_count: r.expired.length,
      expiring_count: r.expiring.length,
      status: res.ok ? "enviado" : "error",
      error: res.ok ? null : res.error,
    });
    await new Promise((ok) => setTimeout(ok, 600));
  }
  return summary;
}
