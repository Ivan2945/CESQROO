"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { undoGroupAction } from "../history-actions";
import { ghost } from "../ui";

export default function UndoButton({ txs, summary }: { txs: number[]; summary: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function undo() {
    if (!window.confirm(`¿Deshacer esta operación?\n\n${summary}`)) return;
    setMsg(null);
    start(async () => {
      const res = await undoGroupAction(txs);
      setMsg({ ok: res.ok, text: res.message });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className={ghost} onClick={undo} disabled={pending}>
        {pending ? "Deshaciendo…" : "Deshacer"}
      </button>
      {msg ? (
        <span className={"max-w-64 text-right text-xs font-semibold " + (msg.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>{msg.text}</span>
      ) : null}
    </div>
  );
}
