"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setClubArchivedAction } from "../actions";
import { Notice, danger, ghost } from "../../ui";

export default function ArchiveClub({ clubId, clubName, archived }: { clubId: string; clubName: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function run() {
    const text = archived
      ? `¿Reactivar ${clubName}? Sus jinetes y caballos vuelven al estatus que tenían antes de archivar el club.`
      : `¿Archivar ${clubName}? Todos sus jinetes y caballos pasarán a Archivado y se cancelarán sus transferencias pendientes.`;
    if (!window.confirm(text)) return;
    setMsg(null);
    start(async () => {
      const res = await setClubArchivedAction(clubId, !archived);
      setMsg({ ok: res.ok, text: res.message });
      router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      <div>
        <button type="button" className={archived ? ghost : danger} onClick={run} disabled={pending}>
          {pending ? "Procesando…" : archived ? "Reactivar club" : "Archivar club"}
        </button>
      </div>
      {msg ? <Notice ok={msg.ok}>{msg.text}</Notice> : null}
    </div>
  );
}
