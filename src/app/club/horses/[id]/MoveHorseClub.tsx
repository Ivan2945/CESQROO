"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveHorseClubAction } from "../actions";
import { Notice, ghost, input, label, primary } from "../../ui";

type Club = { id: string; name: string };

export default function MoveHorseClub({ horseId, currentClubId, clubs }: { horseId: string; currentClubId: string; clubs: Club[] }) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const options = clubs.filter((c) => c.id !== currentClubId);

  function run(dryRun: boolean) {
    setMsg(null);
    if (!target) return setMsg({ ok: false, text: "Seleccione un club destino." });
    if (!dryRun && !window.confirm("¿Confirmar el cambio de club de este caballo?")) return;
    start(async () => {
      const res = await moveHorseClubAction(horseId, target, dryRun);
      if (!res || !res.ok) return setMsg({ ok: false, text: res?.message ?? "Error." });
      const d = res.data;
      const parts = [
        `${d.tests} Coggins se moverán con el caballo`,
        `${d.linksKept} vínculo(s) con jinetes del club destino se conservan`,
        `${d.linksDropped} vínculo(s) con jinetes de otros clubes se eliminan`,
      ];
      if (d.memberships) parts.push(`sigue en ${d.memberships} membresía(s) actual(es) del jinete; revise Membresías si debe cambiar`);
      setMsg({ ok: true, text: (dryRun ? "Vista previa: " : "Listo: ") + parts.join(" · ") + "." });
      if (!dryRun) router.refresh();
    });
  }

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
      <div className="flex gap-2">
        <button type="button" onClick={() => run(true)} disabled={pending} className={ghost + " py-2"}>
          Previsualizar
        </button>
        <button type="button" onClick={() => run(false)} disabled={pending} className={primary}>
          {pending ? "Procesando…" : "Cambiar de club"}
        </button>
      </div>
      {msg ? <Notice ok={msg.ok}>{msg.text}</Notice> : null}
    </div>
  );
}
