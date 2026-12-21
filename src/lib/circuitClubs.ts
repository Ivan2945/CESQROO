import { supabaseAdmin } from "@/lib/supabase/admin";

export async function circuitClubs(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabaseAdmin.from("clubs").select("id, name, kind, archived_at").order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((c) => (c.kind ?? "circuito") === "circuito" && !c.archived_at)
    .map((c) => ({ id: c.id as string, name: c.name as string }));
}
