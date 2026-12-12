import { headers } from "next/headers";
import { supabaseServer } from "@/lib/supabaseServer";
import { showAdminEventIds } from "@/lib/auth/eventAccess";
import { appForHost, clubUrl, showsUrl, type AppKind } from "./hosts";

export async function currentApp(): Promise<AppKind> {
  const h = await headers();
  return appForHost(h.get("x-forwarded-host") || h.get("host"));
}

export async function homeForCurrentUser(): Promise<string> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "/login";

  const app = await currentApp();
  const { data: isAdmin } = await supabase.rpc("is_admin");
  const showAdmin = !isAdmin && (await showAdminEventIds(user.id)).length > 0;

  if (app === "club") return "/club";
  if (app === "shows") {
    if (isAdmin) return "/admin";
    if (showAdmin) return "/admin/admon-eventos";
    return clubUrl("/club");
  }
  if (app === "public") return isAdmin || showAdmin ? showsUrl(isAdmin ? "/admin" : "/admin/admon-eventos") : clubUrl("/club");
  return isAdmin ? "/admin" : "/club";
}
