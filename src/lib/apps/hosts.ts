export type AppKind = "club" | "shows" | "public" | "any";

const clean = (v: string | undefined, fallback: string) => (v || fallback).trim().toLowerCase();

export const CLUB_HOST = clean(process.env.NEXT_PUBLIC_CLUB_HOST, "club.cesqroo.com");
export const SHOWS_HOST = clean(process.env.NEXT_PUBLIC_SHOWS_HOST, "app.lacompe.digital");
export const PUBLIC_DOMAIN = clean(process.env.PUBLIC_BASE_DOMAIN, "lacompe.digital");

const CIRCUIT_HOSTS: Record<string, string> = {
  cesqroo: clean(process.env.NEXT_PUBLIC_CESQROO_HOST, "concursos.cesqroo.com"),
};

export function bareHost(host: string | null | undefined) {
  return (host || "").toLowerCase().split(",")[0].trim().replace(/:\d+$/, "");
}

export function appForHost(host: string | null | undefined): AppKind {
  const h = bareHost(host);
  if (!h) return "any";
  if (h === CLUB_HOST) return "club";
  if (h === SHOWS_HOST || h === `app.${PUBLIC_DOMAIN}`) return "shows";
  if (Object.values(CIRCUIT_HOSTS).includes(h)) return "public";
  if (h.startsWith("inscripciones.") || h === PUBLIC_DOMAIN || h.endsWith("." + PUBLIC_DOMAIN)) return "public";
  return "any";
}

export function circuitSubdomain(host: string | null | undefined) {
  const h = bareHost(host);
  const own = Object.keys(CIRCUIT_HOSTS).find((sub) => CIRCUIT_HOSTS[sub] === h);
  if (own) return own;
  if (appForHost(h) !== "public" || !h.endsWith("." + PUBLIC_DOMAIN)) return "";
  return h.slice(0, -(PUBLIC_DOMAIN.length + 1));
}

export function circuitHost(subdomain: string) {
  return CIRCUIT_HOSTS[subdomain] ?? `${subdomain}.${PUBLIC_DOMAIN}`;
}

export function isClubPath(path: string) {
  return path === "/club" || path.startsWith("/club/");
}

export function isShowsPath(path: string) {
  return path === "/admin" || path.startsWith("/admin/");
}

export function clubUrl(path = "/club") {
  return `https://${CLUB_HOST}${path}`;
}

export function showsUrl(path = "/admin") {
  return `https://${SHOWS_HOST}${path}`;
}

export function hrefFor(app: AppKind, target: "club" | "shows", path: string) {
  if (app === "any" || app === target) return path;
  return target === "club" ? clubUrl(path) : showsUrl(path);
}
