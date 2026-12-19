export type NameParts = { full_name?: string | null; first_name?: string | null; last_name?: string | null };

export function riderName(r: NameParts | null | undefined) {
  if (!r) return "";
  const full = (r.full_name ?? "").trim();
  const built = [r.first_name, r.last_name].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
  return (full || built).replace(/\s+/g, " ");
}

export function byName<T>(get: (x: T) => string) {
  return (a: T, b: T) => get(a).localeCompare(get(b), "es", { sensitivity: "base" });
}
