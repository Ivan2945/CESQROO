import { sendGlobalReport } from "@/lib/coggins/report";
import { emailConfigured } from "@/lib/email/send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!emailConfigured()) return Response.json({ error: "Correo no configurado." }, { status: 500 });
  try {
    const summary = await sendGlobalReport({ trigger: "cron" });
    return Response.json({ ok: true, ...summary });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Error" }, { status: 500 });
  }
}
