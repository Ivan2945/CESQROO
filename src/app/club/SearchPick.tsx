"use client";

import { useState } from "react";
import { input } from "./ui";

export type PickItem = { id: string; label: string; hint?: string };

function esc(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fold(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export default function SearchPick({
  items,
  query,
  selected,
  onQueryChange,
  onPick,
  onCreate,
  createLabel,
  placeholder,
  disabled,
  className,
}: {
  items: PickItem[];
  query: string;
  selected: "existing" | "new" | null;
  onQueryChange: (text: string) => void;
  onPick: (item: PickItem) => void;
  onCreate?: (text: string) => void;
  createLabel?: (text: string) => string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const q = fold(query.trim());
  const rank = (label: string) => {
    const l = fold(label);
    if (l === q) return 0;
    if (l.startsWith(q)) return 1;
    if (new RegExp(`\\b${esc(q)}`).test(l)) return 2;
    return 3;
  };
  const filtered = (q ? items.filter((it) => fold(it.label).includes(q) || fold(it.hint ?? "").includes(q)) : items)
    .slice()
    .sort((a, b) => (q ? rank(a.label) - rank(b.label) : 0) || a.label.localeCompare(b.label, "es"))
    .slice(0, 10);
  const exact = items.some((it) => fold(it.label) === q);
  const showCreate = !!onCreate && q.length > 0 && !exact && selected !== "existing";

  return (
    <div className={"relative " + (className ?? "")}>
      <input
        className={input + (selected ? " pr-20" : "")}
        value={query}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        onChange={(e) => {
          onQueryChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
      />
      {selected ? (
        <span
          className={
            "pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 text-xs font-semibold " +
            (selected === "new"
              ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300")
          }
        >
          {selected === "new" ? "Nuevo" : "✓"}
        </span>
      ) : null}
      {open && !disabled && (filtered.length > 0 || showCreate) ? (
        <ul className="absolute z-20 mt-1 max-h-64 w-full min-w-56 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {filtered.map((it) => (
            <li key={it.id}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onPick(it);
                  setOpen(false);
                }}
                className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm text-slate-900 hover:bg-blue-50 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span>{it.label}</span>
                {it.hint ? <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{it.hint}</span> : null}
              </button>
            </li>
          ))}
          {!q && items.length > filtered.length ? (
            <li className="px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400">Escriba para buscar entre {items.length}…</li>
          ) : null}
          {showCreate ? (
            <li>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onCreate!(query.trim());
                  setOpen(false);
                }}
                className="block w-full px-3 py-2 text-left text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-slate-800"
              >
                + {createLabel ? createLabel(query.trim()) : `Crear "${query.trim()}"`}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
