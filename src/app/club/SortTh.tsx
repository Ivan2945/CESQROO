import Link from "next/link";
import { th } from "./ui";

export type SortDir = "asc" | "desc";

export function sortRows<T>(rows: T[], key: (row: T) => string | number | null | undefined, dir: SortDir) {
  const factor = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const xe = x === null || x === undefined || x === "";
    const ye = y === null || y === undefined || y === "";
    if (xe && ye) return 0;
    if (xe) return 1;
    if (ye) return -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * factor;
    return String(x).localeCompare(String(y), "es", { numeric: true, sensitivity: "base" }) * factor;
  });
}

export function SortTh({
  label,
  col,
  sort,
  dir,
  basePath,
  params,
  className,
}: {
  label: string;
  col: string;
  sort: string;
  dir: SortDir;
  basePath: string;
  params: Record<string, string>;
  className?: string;
}) {
  const active = sort === col;
  const nextDir: SortDir = active && dir === "asc" ? "desc" : "asc";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  p.set("sort", col);
  p.set("dir", nextDir);
  return (
    <th className={(className ?? th) + " whitespace-nowrap"}>
      <Link
        href={`${basePath}?${p.toString()}`}
        className={"inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 " + (active ? "text-slate-900 dark:text-slate-100" : "")}
      >
        {label}
        <span className={active ? "" : "opacity-30"}>{active ? (dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </Link>
    </th>
  );
}
