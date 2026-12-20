"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelTransferAction, requestTransferAction } from "./transfer-actions";
import { Notice, ghost, input, label, primary } from "./ui";

type Club = { id: string; name: string };

export default function SendToClub({
  kind,
  recordId,
  recordName,
  currentClubId,
  clubs,
  pendingTransfer,
}: {
  kind: "horse" | "rider";
  recordId: string;
  recordName: string;
  currentClubId: string;
  clubs: Club[];
  pendingTransfer: { id: string; toClubName: string } | null;
}) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [moveHorses, setMoveHorses] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const options = clubs.filter((c) => c.id !== currentClubId);

  if (pendingTransfer) {
    return (
      <div className="grid gap-3">
        <p className="text-sm">
          Solicitud enviada a <span className="font-semibold">{pendingTransfer.toClubName}</span>. Está pendiente de que ese club la acepte.
        </p>
        <div>
          <button
            type="button"
            className={ghost}
            disabled={pending}
            onClick={() => {
              if (!window.confirm("¿Cancelar la solicitud?")) return;
              start(async () => {
                const res = await cancelTransferAction(pendingTransfer.id);
                setMsg({ ok: res.ok, text: res.message });
                router.refresh();
              });
            }}
          >
            Cancelar solicitud
          </button>
        </div>
        {msg ? <Notice ok={msg.ok}>{msg.text}</Notice> : null}
      </div>
    );
  }

  function send() {
    const club = options.find((c) => c.id === target);
    if (!club) return setMsg({ ok: false, text: "Seleccione un club destino." });
    if (!window.confirm(`¿Enviar ${recordName} a ${club.name}? El cambio se aplica cuando ${club.name} lo acepte.`)) return;
    setMsg(null);
    start(async () => {
      const res = await requestTransferAction(kind, recordId, target, moveHorses);
      setMsg({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    });
  }

  return (
    <div className="grid max-w-xl gap-4">
      <label className={label}>
        <span>Club destino</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className={input} disabled={pending}>
          <option value="">Seleccione…</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {kind === "rider" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-blue-600" checked={moveHorses} onChange={(e) => setMoveHorses(e.target.checked)} />
          Enviar también sus caballos (los compartidos con otro jinete se quedan)
        </label>
      ) : null}
      <div>
        <button type="button" onClick={send} disabled={pending || !target} className={primary}>
          {pending ? "Enviando…" : "Enviar solicitud"}
        </button>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">Los vínculos con {kind === "horse" ? "jinetes" : "caballos"} se conservan.</p>
      {msg ? <Notice ok={msg.ok}>{msg.text}</Notice> : null}
    </div>
  );
}
