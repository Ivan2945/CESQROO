"use client";

import { useState } from "react";
import { applyCircuitDefaultsAction } from "@/app/admin/circuitos/actions";

export default function ApplyCircuitDefaultsButton({ eventId }: { eventId: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    if (!window.confirm("¿Reemplazar la configuración de este evento con los valores del circuito? Se pierden los cambios hechos aquí.")) return;
    setBusy(true);
    const res = await applyCircuitDefaultsAction(eventId);
    setBusy(false);
    if (res?.ok) window.location.reload();
    else setMsg(res?.message ?? "No se pudo aplicar.");
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-300"
      >
        {busy ? "Aplicando…" : "Cargar valores del circuito"}
      </button>
      {msg && <span className="text-xs text-red-600 dark:text-red-400">{msg}</span>}
    </span>
  );
}
