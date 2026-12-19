"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { mergeRecordsAction } from "./merge-actions";
import { Notice, ghost, primary } from "./ui";

type Picked = { id: string; label: string; reg: string };

export default function MergeSelection({ kind, enabled, children }: { kind: "rider" | "horse"; enabled: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [keep, setKeep] = useState<string>("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function onChange(e: React.ChangeEvent<HTMLDivElement>) {
    const el = e.target as unknown as HTMLInputElement;
    const id = el?.dataset?.mergeId;
    if (!id) return;
    setMsg(null);
    setPicked((p) => {
      const next = el.checked ? [...p.filter((x) => x.id !== id), { id, label: el.dataset.mergeLabel ?? id, reg: el.dataset.mergeReg ?? "" }] : p.filter((x) => x.id !== id);
      const sorted = [...next].sort((a, b) => (a.reg || "~").localeCompare(b.reg || "~"));
      setKeep((k) => (next.some((x) => x.id === k) ? k : sorted[0]?.id ?? ""));
      return next;
    });
  }

  function clear() {
    setPicked([]);
    setKeep("");
    document.querySelectorAll<HTMLInputElement>("input[data-merge-id]").forEach((i) => (i.checked = false));
  }

  function merge() {
    const keepItem = picked.find((p) => p.id === keep);
    if (!keepItem) return;
    const others = picked.filter((p) => p.id !== keep);
    if (!window.confirm(`Se fusionarán ${others.length} registro(s) en "${keepItem.label}". Se conserva su número de registro y los demás se eliminan. ¿Continuar?`)) return;
    start(async () => {
      const res = await mergeRecordsAction(kind, keep, others.map((o) => o.id));
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) clear();
      router.refresh();
    });
  }

  if (!enabled) return <>{children}</>;

  return (
    <div onChange={onChange}>
      {msg ? (
        <div className="mb-3">
          <Notice ok={msg.ok}>{msg.text}</Notice>
        </div>
      ) : null}
      {picked.length ? (
        <div className="sticky top-2 z-10 mb-3 rounded-xl border border-blue-300 bg-blue-50 p-3 text-sm dark:border-blue-800 dark:bg-blue-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {picked.length} seleccionado{picked.length === 1 ? "" : "s"}
              {picked.length < 2 ? " · seleccione al menos 2 para fusionar" : " · elija cuál conservar"}
            </span>
            <div className="flex gap-2">
              <button type="button" className={ghost} onClick={clear} disabled={pending}>
                Limpiar
              </button>
              <button type="button" className={primary + " py-1.5"} onClick={merge} disabled={pending || picked.length < 2 || !keep}>
                {pending ? "Fusionando…" : `Fusionar ${picked.length}`}
              </button>
            </div>
          </div>
          {picked.length >= 2 ? (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {picked.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-1.5">
                  <input type="radio" name={`keep-${kind}`} className="accent-blue-600" checked={keep === p.id} onChange={() => setKeep(p.id)} />
                  <span className={keep === p.id ? "font-semibold" : ""}>
                    Conservar {p.label}
                  </span>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
