import { supabaseAdmin } from "@/lib/supabase/admin";
import { showRoster } from "@/lib/catalog/roster";
import { eventCogginsContextBySlug } from "@/lib/coggins/eventCheck";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const [roster, { data: clubs }] = await Promise.all([
      eventCogginsContextBySlug(slug).then((ctx) => showRoster(ctx)),
      supabaseAdmin.from("show_clubs").select("id, name").order("name", { ascending: true }),
    ]);
    return Response.json({ riders: roster.riders, horses: roster.horses, clubs: clubs ?? [] });
  } catch {
    return Response.json({ error: "No se pudo cargar el roster." }, { status: 500 });
  }
}
