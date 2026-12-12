// Generate a URL-safe, reasonably-unique slug from a club name.
export function slugify(name: string): string {
  const base =
    (name || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "") // strip accents
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "club";
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base}-${suffix}`;
}

export function slugPart(text: string): string {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function eventYear(saturdayDate?: string | null, sundayDate?: string | null): number | null {
  const d = saturdayDate || sundayDate;
  const y = d ? Number(d.slice(0, 4)) : NaN;
  return Number.isFinite(y) && y > 1900 ? y : null;
}

export function composeEventSlug(circuit: string | null | undefined, year: number | null, show: string): string {
  const s = slugPart(show);
  return circuit && year ? `${slugPart(circuit)}-${year}-${s}` : s;
}

export function parseEventSlug(slug: string): { circuit: string; year: number; show: string } | null {
  const m = /^([a-z0-9]+(?:-[a-z0-9]+)*?)-(\d{4})-([a-z0-9][a-z0-9-]*)$/.exec(slug || "");
  return m ? { circuit: m[1], year: Number(m[2]), show: m[3] } : null;
}

export function eventPath(slug: string, kind: "signup" | "resultados" = "signup"): string {
  const p = parseEventSlug(slug);
  if (!p) return `/${kind}/${slug}`;
  const base = `/${p.circuit}/${p.year}/${p.show}`;
  return kind === "resultados" ? `${base}/resultados` : base;
}

export function prettyEventRewrite(pathname: string): string | null {
  const m = /^\/([a-z0-9-]+)\/(\d{4})\/([a-z0-9-]+)(\/.*)?$/.exec(pathname);
  if (!m) return null;
  const slug = `${m[1]}-${m[2]}-${m[3]}`;
  const rest = (m[4] || "").replace(/\/$/, "");
  if (rest === "/resultados" || rest.startsWith("/resultados/")) return `/resultados/${slug}${rest.slice("/resultados".length)}`;
  return `/signup/${slug}${rest}`;
}
