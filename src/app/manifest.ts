import type { MetadataRoute } from "next";
import { currentInstallApp } from "@/lib/apps/install";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const app = await currentInstallApp();
  return {
    name: app.name,
    short_name: app.shortName,
    description: app.description,
    start_url: app.startUrl,
    scope: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: app.themeColor,
    icons: [
      { src: `/icons/${app.icon}-192.png`, sizes: "192x192", type: "image/png" },
      { src: `/icons/${app.icon}-512.png`, sizes: "512x512", type: "image/png" },
      { src: `/icons/${app.icon}-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
