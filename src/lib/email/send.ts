import nodemailer from "nodemailer";

export type EmailInput = { to: string[]; subject: string; html: string; text?: string; bcc?: string[]; replyTo?: string };

export function emailConfigured() {
  return !!process.env.SMTP_HOST && !!process.env.SMTP_USER && !!process.env.SMTP_PASS && !!process.env.REMINDER_FROM;
}

let transport: nodemailer.Transporter | null = null;

function getTransport() {
  if (transport) return transport;
  const port = Number(process.env.SMTP_PORT || 465);
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

export async function sendEmail(input: EmailInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!emailConfigured()) return { ok: false, error: "Falta configurar SMTP_HOST, SMTP_USER, SMTP_PASS o REMINDER_FROM en el servidor." };
  if (!input.to.length) return { ok: false, error: "Sin destinatarios." };
  try {
    const info = await getTransport().sendMail({
      from: process.env.REMINDER_FROM,
      to: input.to,
      bcc: input.bcc?.length ? input.bcc : undefined,
      replyTo: input.replyTo || process.env.REMINDER_REPLY_TO || undefined,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    return { ok: true, id: info.messageId ?? "" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error SMTP" };
  }
}
