import { supabaseAdmin } from "@/lib/supabase/admin";
import { showRoster } from "@/lib/catalog/roster";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [roster, { data: clubs }] = await Promise.all([
      showRoster(),
      supabaseAdmin.from("show_clubs").select("id, name").order("name", { ascending: true }),
    ]);
    return Response.json({ riders: roster.riders, horses: roster.horses, clubs: clubs ?? [] });
  } catch {
    return Response.json({ error: "No se pudo cargar el roster." }, { status: 500 });
  }
}
