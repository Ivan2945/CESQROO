"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { mergeRecordsAction } from "./merge-actions";
import { bulkStatusAction } from "./status-actions";
import { HORSE_STATUSES, RIDER_STATUSES } from "@/lib/recordStatus";
import { Notice, ghost, input, primary } from "./ui";

type Picked = { id: string; label: string; reg: string };

export default function MergeSelection({
  kind,
  enabled,
  canMerge = true,
  children,
}: {
  kind: "rider" | "horse";
  enabled: boolean;
  canMerge?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [keep, setKeep] = useState<string>("");
  const [newStatus, setNewStatus] = useState<string>("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const statuses = kind === "horse" ? HORSE_STATUSES : RIDER_STATUSES;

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
    setNewStatus("");
    document.querySelectorAll<HTMLInputElement>("input[data-merge-id]").forEach((i) => (i.checked = false));
  }

  function selectAll(checked: boolean) {
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>("input[data-merge-id]"));
    boxes.forEach((b) => (b.checked = checked));
    setMsg(null);
    if (!checked) return clear();
    const next = boxes.map((b) => ({ id: b.dataset.mergeId!, label: b.dataset.mergeLabel ?? b.dataset.mergeId!, reg: b.dataset.mergeReg ?? "" }));
    setPicked(next);
    setKeep((k) => (next.some((x) => x.id === k) ? k : [...next].sort((a, b) => (a.reg || "~").localeCompare(b.reg || "~"))[0]?.id ?? ""));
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

  function applyStatus() {
    const label = statuses.find((s) => s.value === newStatus)?.label;
    if (!label || !picked.length) return;
    if (!window.confirm(`Se cambiará el estatus de ${picked.length} registro(s) a "${label}". ¿Continuar?`)) return;
    start(async () => {
      const res = await bulkStatusAction(kind, picked.map((p) => p.id), newStatus);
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
      <div className="mb-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <button type="button" className="font-semibold text-blue-700 hover:underline dark:text-blue-400" onClick={() => selectAll(true)} disabled={pending}>
          Seleccionar todos
        </button>
        {picked.length ? (
          <button type="button" className="font-semibold text-blue-700 hover:underline dark:text-blue-400" onClick={() => selectAll(false)} disabled={pending}>
            Quitar selección
          </button>
        ) : null}
      </div>
      {picked.length ? (
        <div className="sticky top-2 z-10 mb-3 rounded-xl border border-blue-300 bg-blue-50 p-3 text-sm text-slate-900 dark:border-blue-800 dark:bg-blue-950/60 dark:text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {picked.length} seleccionado{picked.length === 1 ? "" : "s"}
              {canMerge && picked.length >= 2 ? " · para fusionar, elija cuál conservar" : ""}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} disabled={pending} className={input + " w-40 py-1.5"} aria-label="Nuevo estatus">
                <option value="">Cambiar estatus a…</option>
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button type="button" className={primary + " py-1.5"} onClick={applyStatus} disabled={pending || !newStatus}>
                {pending ? "Guardando…" : "Aplicar"}
              </button>
              {canMerge ? (
                <button type="button" className={ghost} onClick={merge} disabled={pending || picked.length < 2 || !keep}>
                  {pending ? "Fusionando…" : `Fusionar ${picked.length}`}
                </button>
              ) : null}
              <button type="button" className={ghost} onClick={clear} disabled={pending}>
                Limpiar
              </button>
            </div>
          </div>
          {canMerge && picked.length >= 2 ? (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {picked.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-1.5">
                  <input type="radio" name={`keep-${kind}`} className="accent-blue-600" checked={keep === p.id} onChange={() => setKeep(p.id)} />
                  <span className={keep === p.id ? "font-semibold" : ""}>Conservar {p.label}</span>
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
