"use client";

import { useState, useTransition } from "react";
import { sendReportsNowAction } from "./reminder-actions";
import { Notice, card, ghost, primary, sectionTitle } from "../ui";

export default function ReportPanel({ isAdmin }: { isAdmin: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function send() {
    if (!window.confirm("¿Enviar el reporte mensual a todos los clubes del circuito ahora?")) return;
    setMsg(null);
    start(async () => {
      const res = await sendReportsNowAction();
      if (!res.ok) return setMsg({ ok: false, text: res.message });
      const s = res.data;
      setMsg({
        ok: s.failed === 0,
        text: `Enviados: ${s.sent} · Sin destinatarios: ${s.skipped} · Con error: ${s.failed}${s.details.filter((d) => d.error).map((d) => ` · ${d.club}: ${d.error}`).join("")}`,
      });
    });
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>Reporte mensual</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Una página con todos los clubes del circuito: caballos, vigentes, por vencer y vencidos. Se envía a cada club el día 1 de cada mes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/api/coggins/report-pdf" target="_blank" rel="noreferrer" className={ghost + " py-2"}>
            Ver PDF
          </a>
          {isAdmin ? (
            <button type="button" className={primary} disabled={pending} onClick={send}>
              {pending ? "Enviando…" : "Enviar a todos ahora"}
            </button>
          ) : null}
        </div>
      </div>
      {msg ? (
        <div className="mt-3">
          <Notice ok={msg.ok}>{msg.text}</Notice>
        </div>
      ) : null}
    </section>
  );
}
