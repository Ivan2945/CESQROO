import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { applyClubScope } from "@/lib/db/applyClubScope";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, profile, clubId } = await requireClubAdmin();

  let q = supabase.from("horse_tests").select("source_path").eq("id", id);
  q = applyClubScope(q, profile, clubId);
  const { data } = await q.maybeSingle();

  if (!data?.source_path) return new Response("PDF no disponible.", { status: 404 });

  const { data: signed, error } = await supabaseAdmin.storage.from("lab-pdfs").createSignedUrl(data.source_path, 120);
  if (error || !signed?.signedUrl) return new Response("PDF no disponible.", { status: 404 });

  return Response.redirect(signed.signedUrl, 302);
}
