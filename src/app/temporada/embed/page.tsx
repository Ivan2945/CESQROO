import type { Metadata } from "next";
import { headers } from "next/headers";
import { Inter, Playfair_Display } from "next/font/google";
import { circuitSubdomain } from "@/lib/apps/hosts";
import { getPublicSeason } from "@/lib/season/public";
import SeasonEmbed from "./SeasonEmbed";

const inter = Inter({ subsets: ["latin"] });
const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-title" });

export const metadata: Metadata = {
  title: "Resultados de la temporada · CESQROO",
  robots: { index: false },
};

export default async function SeasonEmbedPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const requested = Number((await searchParams).year);
  const year = Number.isInteger(requested) && requested > 2000 && requested < 2100 ? requested : new Date().getFullYear();
  const h = await headers();
  const subdomain = circuitSubdomain(h.get("x-forwarded-host") || h.get("host")) || "cesqroo";
  const season = await getPublicSeason(subdomain, year);

  return (
    <div className={`${inter.className} ${playfair.variable}`}>
      <style>{`html,body{background:#fff!important;color-scheme:light}body>header{display:none!important}body>main{padding:2px!important}`}</style>
      {season ? <SeasonEmbed season={season} /> : <p className="p-4 text-sm text-[#4a5568]">Temporada no disponible.</p>}
    </div>
  );
}
