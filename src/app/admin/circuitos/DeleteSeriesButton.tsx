"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteSeriesAction } from "./actions";

export default function DeleteSeriesButton({ id, name, events }: { id: string; name: string; events: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    const warn = events
      ? `¿Eliminar el circuito ${name}? Sus ${events} evento(s) se quedan, pero sin circuito.`
      : `¿Eliminar el circuito ${name}?`;
    if (!window.confirm(warn)) return;
    setBusy(true);
    const res = await deleteSeriesAction(id);
    setBusy(false);
    if (res?.ok) router.push("/admin/circuitos");
    else setMsg(res?.message ?? "No se pudo eliminar.");
  }

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
      >
        {busy ? "Eliminando…" : "Eliminar circuito"}
      </button>
      {msg && <span className="text-sm text-red-600 dark:text-red-400">{msg}</span>}
    </span>
  );
}
