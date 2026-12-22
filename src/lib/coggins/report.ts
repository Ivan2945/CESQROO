import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/send";
import { latestByHorse, todayISO } from "@/lib/coggins/status";
import { isTracked } from "@/lib/recordStatus";
import { all, emailsByUserId } from "@/lib/coggins/reminders";

export type ReportCounts = { total: number; valid: number; expiring: number; recent: number; overdue: number; none: number };
export type ReportRow = ReportCounts & { clubId: string; clubName: string; recipients: string[] };
export type GlobalReport = { asOf: string; rows: ReportRow[]; totals: ReportCounts };

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} de ${MONTHS[m - 1]} de ${y}`;
}

function monthLabel(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const empty = (): ReportCounts => ({ total: 0, valid: 0, expiring: 0, recent: 0, overdue: 0, none: 0 });

export async function buildGlobalReport(): Promise<GlobalReport> {
  const [clubs, horses, tests, profiles, emails] = await Promise.all([
    all<{ id: string; name: string; email: string | null; kind: string | null; archived_at: string | null }>("clubs", "id, name, email, kind, archived_at"),
    all<{ id: string; club_id: string; status: string | null }>("horses", "id, club_id, status"),
    all<{ horse_id: string; test_date: string; expires_on: string; result: string | null }>("horse_tests", "horse_id, test_date, expires_on, result"),
    all<{ user_id: string; club_id: string | null; role: string }>("profiles", "user_id, club_id, role"),
    emailsByUserId(),
  ]);

  const today = todayISO();
  const latest = latestByHorse(tests);
  const rows: ReportRow[] = [];
  const totals = empty();

  for (const c of clubs) {
    if ((c.kind ?? "circuito") !== "circuito" || c.archived_at) continue;
    const r: ReportRow = { ...empty(), clubId: c.id, clubName: c.name, recipients: [] };
    for (const h of horses) {
      if (h.club_id !== c.id || !isTracked(h.status)) continue;
      r.total += 1;
      const t = latest.get(h.id);
      if (!t) {
        r.none += 1;
        continue;
      }
      const days = daysBetween(today, t.expires_on);
      if (days > 30) r.valid += 1;
      else if (days >= 0) r.expiring += 1;
      else if (days >= -30) r.recent += 1;
      else r.overdue += 1;
    }
    if (!r.total) continue;
    const recipients = new Set<string>();
    for (const p of profiles) if (p.club_id === c.id && p.role === "club_admin" && emails.get(p.user_id)) recipients.add(emails.get(p.user_id)!);
    if (c.email?.trim()) recipients.add(c.email.trim().toLowerCase());
    r.recipients = [...recipients];
    rows.push(r);
    for (const k of Object.keys(totals) as (keyof ReportCounts)[]) totals[k] += r[k];
  }

  rows.sort((a, b) => a.clubName.localeCompare(b.clubName, "es"));
  return { asOf: today, rows, totals };
}

const W = 792;
const H = 612;
const M = 36;
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const LINE = rgb(0.85, 0.87, 0.9);
const ZEBRA = rgb(0.97, 0.98, 0.99);
const GREEN = rgb(0.02, 0.59, 0.41);
const AMBER = rgb(0.85, 0.47, 0.02);
const ORANGE = rgb(0.92, 0.35, 0.05);
const RED = rgb(0.73, 0.11, 0.11);
const GRAY = rgb(0.58, 0.62, 0.68);

function safe(s: string) {
  return Array.from(s.normalize("NFC"))
    .map((ch) => {
      if (ch.charCodeAt(0) <= 255) return ch;
      const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return base.length === 1 && base.charCodeAt(0) <= 255 ? base : "?";
    })
    .join("");
}

function fit(font: PDFFont, s: string, size: number, maxW: number) {
  let out = safe(s);
  if (font.widthOfTextAtSize(out, size) <= maxW) return out;
  while (out.length > 1 && font.widthOfTextAtSize(out + "...", size) > maxW) out = out.slice(0, -1);
  return out + "...";
}

function text(page: PDFPage, s: string, x: number, yTop: number, size: number, font: PDFFont, color: RGB = INK, opts: { maxW?: number; align?: "left" | "right" | "center" } = {}) {
  const str = opts.maxW ? fit(font, s, size, opts.maxW) : safe(s);
  const w = font.widthOfTextAtSize(str, size);
  const dx = opts.align === "right" ? -w : opts.align === "center" ? -w / 2 : 0;
  page.drawText(str, { x: x + dx, y: H - yTop - size, size, font, color });
}

const BUCKETS: { key: keyof ReportCounts; label: string[]; color: RGB }[] = [
  { key: "valid", label: ["Vigentes", "más de 30 días"], color: GREEN },
  { key: "expiring", label: ["Vencen en", "30 días o menos"], color: AMBER },
  { key: "recent", label: ["Vencidos", "hasta 30 días"], color: ORANGE },
  { key: "overdue", label: ["Vencidos", "más de 30 días"], color: RED },
  { key: "none", label: ["Sin", "Coggins"], color: GRAY },
];

export async function renderGlobalPdf(rep: GlobalReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Reporte de Coggins CESQROO - ${monthLabel(rep.asOf)}`);
  doc.setAuthor("CESQROO");
  const page = doc.addPage([W, H]);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  text(page, "CESQROO · Circuito Estatal de Salto Quintana Roo", M, M, 9, reg, MUTED);
  text(page, "Reporte mensual de Coggins (AIE)", M, M + 14, 20, bold);
  text(page, `Corte al ${longDate(rep.asOf)} · caballos activos e inactivos de los clubes del circuito · vigencia de 180 días`, M, M + 40, 9, reg, MUTED);

  const t = rep.totals;
  const cards = [{ label: "Caballos", value: t.total, color: INK }, ...BUCKETS.map((b) => ({ label: b.label.join(" "), value: t[b.key], color: b.color }))];
  const gap = 8;
  const cw = (W - 2 * M - gap * (cards.length - 1)) / cards.length;
  const cy = M + 62;
  const ch = 52;
  cards.forEach((c, i) => {
    const x = M + i * (cw + gap);
    page.drawRectangle({ x, y: H - cy - ch, width: cw, height: ch, borderColor: LINE, borderWidth: 1 });
    page.drawRectangle({ x, y: H - cy - ch, width: 3, height: ch, color: c.color });
    text(page, c.label, x + 10, cy + 8, 7.5, bold, MUTED, { maxW: cw - 14 });
    text(page, String(c.value), x + 10, cy + 22, 18, bold, c.color);
    if (i > 0 && t.total) text(page, `${Math.round((c.value / t.total) * 100)}%`, x + cw - 8, cy + 28, 9, reg, MUTED, { align: "right" });
  });

  const tableTop = cy + ch + 24;
  const bottom = H - M - 20;
  const n = rep.rows.length + 1;
  const headH = 28;
  const rowH = Math.max(12, Math.min(22, (bottom - tableTop - headH) / Math.max(1, n)));
  const size = rowH >= 18 ? 9.5 : rowH >= 15 ? 8.5 : 7.5;

  const left = M;
  const right = W - M;
  const clubW = 230;
  const totalW = 70;
  const numsX = left + clubW + totalW;
  const numW = (right - numsX) / BUCKETS.length;

  text(page, "Club", left + 6, tableTop + 9, 8, bold, MUTED);
  text(page, "Caballos", left + clubW + totalW - 6, tableTop + 9, 8, bold, MUTED, { align: "right" });
  BUCKETS.forEach((b, i) => {
    const cx = numsX + numW * i + numW / 2;
    text(page, b.label[0], cx, tableTop + 3, 8, bold, b.color, { align: "center" });
    text(page, b.label[1], cx, tableTop + 13, 7, reg, MUTED, { align: "center" });
  });
  page.drawLine({ start: { x: left, y: H - tableTop - headH + 2 }, end: { x: right, y: H - tableTop - headH + 2 }, thickness: 1, color: LINE });

  const drawRow = (label: string, r: ReportCounts, y: number, isTotal: boolean, zebra: boolean) => {
    if (zebra) page.drawRectangle({ x: left, y: H - y - rowH, width: right - left, height: rowH, color: ZEBRA });
    if (isTotal) page.drawLine({ start: { x: left, y: H - y }, end: { x: right, y: H - y }, thickness: 1.2, color: INK });
    const f = isTotal ? bold : reg;
    const ty = y + (rowH - size) / 2;
    text(page, label, left + 6, ty, size, isTotal ? bold : bold, INK, { maxW: clubW - 10 });
    text(page, String(r.total), left + clubW + totalW - 6, ty, size, bold, INK, { align: "right" });
    BUCKETS.forEach((b, i) => {
      const v = r[b.key];
      text(page, String(v), numsX + numW * i + numW / 2, ty, size, v ? (isTotal ? bold : f) : reg, v ? b.color : LINE, { align: "center" });
    });
  };

  let y = tableTop + headH;
  rep.rows.forEach((r, i) => {
    drawRow(r.clubName, r, y, false, i % 2 === 1);
    y += rowH;
  });
  drawRow("Total circuito", t, y, true, false);

  text(page, "Suba los informes de resultados de SENASICA en club.cesqroo.com (sección Coggins) para mantener al día a sus caballos.", M, H - M - 10, 7.5, reg, MUTED, { maxW: W - 2 * M });
  return doc.save();
}

export function renderGlobalEmail(rep: GlobalReport) {
  const subject = `Reporte mensual de Coggins CESQROO — ${monthLabel(rep.asOf)}`;
  const t = rep.totals;
  const cell = "padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:right";
  const head = `<tr style="background:#f1f5f9"><th style="padding:6px 10px;text-align:left">Club</th><th style="${cell}">Caballos</th><th style="${cell};color:#059669">Vigentes +30 d</th><th style="${cell};color:#d97706">Vencen ≤30 d</th><th style="${cell};color:#ea580c">Vencidos ≤30 d</th><th style="${cell};color:#b91c1c">Vencidos +30 d</th><th style="${cell};color:#64748b">Sin Coggins</th></tr>`;
  const line = (name: string, r: ReportCounts, b = false) =>
    `<tr${b ? ' style="font-weight:700;border-top:2px solid #0f172a"' : ""}><td style="padding:6px 10px;border-bottom:1px solid #e2e8f0">${esc(name)}</td><td style="${cell}">${r.total}</td><td style="${cell}">${r.valid}</td><td style="${cell}">${r.expiring}</td><td style="${cell}">${r.recent}</td><td style="${cell}">${r.overdue}</td><td style="${cell}">${r.none}</td></tr>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:760px;margin:0 auto;color:#0f172a">
<h2 style="margin:0 0 4px">Reporte mensual de Coggins</h2>
<p style="margin:0 0 16px;color:#64748b">Clubes del circuito CESQROO · corte al ${longDate(rep.asOf)}</p>
<table style="border-collapse:collapse;font-size:13px;width:100%">${head}${rep.rows.map((r) => line(r.clubName, r)).join("")}${line("Total circuito", t, true)}</table>
<p style="margin-top:16px">El reporte en PDF va adjunto.</p>
<p style="color:#64748b;font-size:12px;margin-top:24px">Suba los informes de SENASICA en el portal para mantener al día a sus caballos. Este reporte se envía el día 1 de cada mes.</p>
</div>`;
  const text = [
    `Reporte mensual de Coggins CESQROO — corte al ${longDate(rep.asOf)}`,
    "",
    ...rep.rows.map((r) => `${r.clubName}: ${r.total} caballos · vigentes +30d ${r.valid} · vencen ≤30d ${r.expiring} · vencidos ≤30d ${r.recent} · vencidos +30d ${r.overdue} · sin Coggins ${r.none}`),
    `Total circuito: ${t.total} caballos · vigentes +30d ${t.valid} · vencen ≤30d ${t.expiring} · vencidos ≤30d ${t.recent} · vencidos +30d ${t.overdue} · sin Coggins ${t.none}`,
  ].join("\n");
  return { subject, html, text };
}

export function reportFilename(rep: GlobalReport) {
  return `Coggins_CESQROO_${rep.asOf.slice(0, 7)}.pdf`;
}

export type ReportSummary = { clubs: number; sent: number; skipped: number; failed: number; details: { club: string; status: string; error?: string }[] };

export async function sendGlobalReport(opts: { trigger: "cron" | "manual" }): Promise<ReportSummary> {
  const rep = await buildGlobalReport();
  const pdf = await renderGlobalPdf(rep);
  const { subject, html, text } = renderGlobalEmail(rep);
  const bcc = (process.env.REMINDER_BCC ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const trigger = opts.trigger === "cron" ? "reporte_cron" : "reporte_manual";
  const summary: ReportSummary = { clubs: rep.rows.length, sent: 0, skipped: 0, failed: 0, details: [] };

  let bccSent = false;
  for (const r of rep.rows) {
    if (!r.recipients.length) {
      summary.skipped += 1;
      summary.details.push({ club: r.clubName, status: "sin_destinatarios" });
      await supabaseAdmin.from("coggins_reminder_log").insert({ club_id: r.clubId, trigger, recipients: [], expired_count: r.recent + r.overdue, expiring_count: r.expiring, status: "sin_destinatarios" });
      continue;
    }
    const res = await sendEmail({
      to: r.recipients,
      bcc: bccSent ? [] : bcc,
      subject,
      html,
      text,
      attachments: [{ filename: reportFilename(rep), content: pdf, contentType: "application/pdf" }],
    });
    if (res.ok) {
      summary.sent += 1;
      bccSent = true;
    } else summary.failed += 1;
    summary.details.push({ club: r.clubName, status: res.ok ? "enviado" : "error", error: res.ok ? undefined : res.error });
    await supabaseAdmin.from("coggins_reminder_log").insert({
      club_id: r.clubId,
      trigger,
      recipients: r.recipients,
      expired_count: r.recent + r.overdue,
      expiring_count: r.expiring,
      status: res.ok ? "enviado" : "error",
      error: res.ok ? null : res.error,
    });
    await new Promise((ok) => setTimeout(ok, 600));
  }
  return summary;
}
