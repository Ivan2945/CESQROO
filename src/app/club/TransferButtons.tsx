"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelTransferAction, decideTransferAction } from "./transfer-actions";
import { danger, ghost, primary } from "./ui";

export default function TransferButtons({ id, canDecide, canCancel, label }: { id: string; canDecide: boolean; canCancel: boolean; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function run(fn: () => Promise<{ ok: boolean; message: string }>, confirmText: string) {
    if (!window.confirm(confirmText)) return;
    setErr(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) setErr(res.message);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canDecide ? (
        <>
          <button type="button" className={primary + " py-1.5"} disabled={pending} onClick={() => run(() => decideTransferAction(id, true), `¿Aceptar ${label} en su club?`)}>
            Aceptar
          </button>
          <button type="button" className={danger} disabled={pending} onClick={() => run(() => decideTransferAction(id, false), `¿Rechazar ${label}?`)}>
            Rechazar
          </button>
        </>
      ) : null}
      {canCancel ? (
        <button type="button" className={ghost} disabled={pending} onClick={() => run(() => cancelTransferAction(id), "¿Cancelar esta solicitud?")}>
          Cancelar solicitud
        </button>
      ) : null}
      {err ? <span className="text-xs font-semibold text-red-600 dark:text-red-400">{err}</span> : null}
    </div>
  );
}
