import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { buildGlobalReport, renderGlobalPdf, reportFilename } from "@/lib/coggins/report";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  await requireClubAdmin();
  const rep = await buildGlobalReport();
  const pdf = await renderGlobalPdf(rep);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${reportFilename(rep)}"`,
      "Cache-Control": "no-store",
    },
  });
}
