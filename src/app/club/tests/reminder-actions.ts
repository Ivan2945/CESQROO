"use server";

import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildReminders, renderReminder, sendReminders, type ClubReminder, type SendSummary } from "@/lib/coggins/reminders";
import { emailConfigured } from "@/lib/email/send";
import { sendGlobalReport, type ReportSummary } from "@/lib/coggins/report";

type Res<T> = { ok: true; data: T } | { ok: false; message: string };

export type ReminderPreview = {
  configured: boolean;
  clubs: (ClubReminder & { subject: string })[];
  log: { club: string; sent_at: string; status: string; recipients: string[]; expired_count: number; expiring_count: number; error: string | null; trigger: string }[];
};

async function admin() {
  const { isAdmin } = await requireClubAdmin();
  if (!isAdmin) throw new Error("Solo administradores.");
}

export async function previewRemindersAction(): Promise<Res<ReminderPreview>> {
  try {
    await admin();
    const [list, { data: log }, { data: clubs }] = await Promise.all([
      buildReminders(),
      supabaseAdmin
        .from("coggins_reminder_log")
        .select("club_id, sent_at, status, recipients, expired_count, expiring_count, error, trigger")
        .order("sent_at", { ascending: false })
        .limit(40),
      supabaseAdmin.from("clubs").select("id, name"),
    ]);
    const name = new Map((clubs ?? []).map((c) => [c.id as string, c.name as string]));
    return {
      ok: true,
      data: {
        configured: emailConfigured(),
        clubs: list.map((r) => ({ ...r, subject: renderReminder(r).subject })),
        log: (log ?? []).map((l) => ({
          club: name.get(l.club_id as string) ?? "—",
          sent_at: l.sent_at as string,
          status: l.status as string,
          recipients: (l.recipients as string[]) ?? [],
          expired_count: l.expired_count as number,
          expiring_count: l.expiring_count as number,
          error: (l.error as string | null) ?? null,
          trigger: l.trigger as string,
        })),
      },
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function sendRemindersNowAction(clubId?: string | null): Promise<Res<SendSummary>> {
  try {
    await admin();
    if (!emailConfigured()) return { ok: false, message: "El correo no está configurado (SMTP_HOST / SMTP_USER / SMTP_PASS / REMINDER_FROM)." };
    return { ok: true, data: await sendReminders({ trigger: "manual", clubId: clubId ?? null }) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}

export async function sendReportsNowAction(): Promise<Res<ReportSummary>> {
  try {
    await admin();
    if (!emailConfigured()) return { ok: false, message: "El correo no está configurado (SMTP_HOST / SMTP_USER / SMTP_PASS / REMINDER_FROM)." };
    return { ok: true, data: await sendGlobalReport({ trigger: "manual" }) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Error." };
  }
}
