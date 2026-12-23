import { cache } from "react";
import { headers } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { appForHost, circuitSubdomain } from "./hosts";

export type InstallApp = {
  name: string;
  shortName: string;
  description: string;
  startUrl: string;
  themeColor: string;
  icon: string;
};

const CIRCUIT_STYLE: Record<string, { icon: string; themeColor: string }> = {
  cesqroo: { icon: "cesqroo", themeColor: "#1b62ab" },
  coparefugio: { icon: "coparefugio", themeColor: "#b45309" },
};

const DEFAULT_STYLE = { icon: "shows", themeColor: "#0f172a" };

async function circuitName(subdomain: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("series").select("name").eq("subdomain", subdomain).maybeSingle();
  return (data as { name: string } | null)?.name ?? null;
}

export const currentInstallApp = cache(async (): Promise<InstallApp> => {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host");
  const app = appForHost(host);

  if (app === "club") {
    return {
      name: "CESQROO Club",
      shortName: "CESQROO Club",
      description: "Administración de clubes CESQROO: jinetes, caballos, Coggins y membresías.",
      startUrl: "/club",
      themeColor: "#1b62ab",
      icon: "club",
    };
  }

  if (app === "public") {
    const sub = circuitSubdomain(host);
    const name = (sub && (await circuitName(sub))) || (sub === "cesqroo" ? "CESQROO" : "La Compe Digital");
    return {
      name,
      shortName: name,
      description: "Inscripciones, listas de entrada y resultados de concursos de salto.",
      startUrl: "/inscripciones",
      ...(CIRCUIT_STYLE[sub] ?? DEFAULT_STYLE),
    };
  }

  return {
    name: "La Compe Shows",
    shortName: "Shows",
    description: "Administración y calificación de concursos de salto.",
    startUrl: "/admin/events",
    ...DEFAULT_STYLE,
  };
});
