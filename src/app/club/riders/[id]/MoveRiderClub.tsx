"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveRiderClubAction } from "../actions";
import { ghost, input, label, primary } from "../../ui";

type Club = { id: string; name: string };

export default function MoveRiderClub({
  riderId,
  currentClubId,
  clubs,
}: {
  riderId: string;
  currentClubId: string;
  clubs: Club[];
}) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [moveHorses, setMoveHorses] = useState(true);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ type: "ok" | "err" | "info"; text: string } | null>(null);

  const options = clubs.filter((c) => c.id !== currentClubId);

  function run(dryRun: boolean) {
    setMsg(null);
    if (!target) {
      setMsg({ type: "err", text: "Seleccione un club destino." });
      return;
    }
    if (!dryRun && !confirm("¿Confirmar el cambio de club de este jinete?")) return;
    start(async () => {
      const res = await moveRiderClubAction(riderId, target, moveHorses, dryRun);
      if (!res || !res.ok) {
        setMsg({ type: "err", text: res?.message ?? "Error al cambiar de club." });
        return;
      }
      const d = (res.data ?? {}) as Record<string, number>;
      if (dryRun) {
        setMsg({
          type: "info",
          text: `Vista previa: ${d.horses_that_would_move ?? 0} caballo(s) se moverían, ${
            d.links_that_would_drop ?? 0
          } vínculo(s) se eliminarían${
            (d.shared_horses_skipped ?? 0) > 0 ? `, ${d.shared_horses_skipped} compartido(s) omitido(s)` : ""
          }.`,
        });
      } else {
        setMsg({
          type: "ok",
          text: `Listo: ${d.horses_moved ?? 0} caballo(s) movido(s), ${d.links_dropped ?? 0} vínculo(s) eliminado(s).`,
        });
        router.refresh();
      }
    });
  }

  const tone =
    msg?.type === "err"
      ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300"
      : msg?.type === "ok"
        ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        : "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300";

  return (
    <div className="grid max-w-xl gap-4">
      <label className={label}>
        <span>Club destino</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className={input}>
          <option value="">Seleccione…</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" className="accent-blue-600" checked={moveHorses} onChange={(e) => setMoveHorses(e.target.checked)} />
        Traer también sus caballos (los compartidos con otro jinete se omiten)
      </label>

      <div className="flex gap-2">
        <button type="button" onClick={() => run(true)} disabled={pending} className={ghost + " py-2"}>
          Previsualizar
        </button>
        <button type="button" onClick={() => run(false)} disabled={pending} className={primary}>
          {pending ? "Procesando…" : "Cambiar de club"}
        </button>
      </div>

      {msg ? <div className={"rounded-lg px-3 py-2 text-sm " + tone}>{msg.text}</div> : null}
    </div>
  );
}
