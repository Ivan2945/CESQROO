"use client";

import { useState, useTransition } from "react";
import { previewRemindersAction, sendRemindersNowAction, type ReminderPreview } from "./reminder-actions";
import { Notice, card, fmtDate, ghost, primary, sectionTitle, th, thead } from "../ui";

function when(iso: string) {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "America/Cancun", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

export default function RemindersPanel() {
  const [data, setData] = useState<ReminderPreview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function load() {
    setMsg(null);
    start(async () => {
      const res = await previewRemindersAction();
      if (!res.ok) return setMsg({ ok: false, text: res.message });
      setData(res.data);
    });
  }

  function send(clubId?: string, clubName?: string) {
    const target = clubName ? `a ${clubName}` : `a ${data?.clubs.filter((c) => c.recipients.length).length ?? 0} club(es)`;
    if (!window.confirm(`¿Enviar el recordatorio de Coggins ${target} ahora?`)) return;
    setMsg(null);
    start(async () => {
      const res = await sendRemindersNowAction(clubId ?? null);
      if (!res.ok) return setMsg({ ok: false, text: res.message });
      const s = res.data;
      setMsg({
        ok: s.failed === 0,
        text: `Enviados: ${s.sent} · Sin destinatarios: ${s.skipped} · Con error: ${s.failed}${s.details.filter((d) => d.error).map((d) => ` · ${d.club}: ${d.error}`).join("")}`,
      });
      const p = await previewRemindersAction();
      if (p.ok) setData(p.data);
    });
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>Recordatorios por correo</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Se envían automáticamente el 15 de cada mes a los clubes del circuito con Coggins vencidos o por vencer en 30 días. El día 1 se envía el reporte mensual.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={ghost + " py-2"} onClick={load} disabled={pending}>
            {pending && !data ? "Cargando…" : data ? "Actualizar" : "Vista previa"}
          </button>
          {data ? (
            <button type="button" className={primary} onClick={() => send()} disabled={pending || !data.configured || !data.clubs.some((c) => c.recipients.length)}>
              Enviar ahora
            </button>
          ) : null}
        </div>
      </div>

      {msg ? (
        <div className="mt-3">
          <Notice ok={msg.ok}>{msg.text}</Notice>
        </div>
      ) : null}

      {data ? (
        <div className="mt-4 space-y-5">
          {!data.configured ? <Notice ok={false}>El envío de correo no está configurado en el servidor (faltan SMTP_HOST, SMTP_USER, SMTP_PASS o REMINDER_FROM).</Notice> : null}

          {data.clubs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className={thead}>
                    <th className={th}>Club</th>
                    <th className={th}>Vencidos</th>
                    <th className={th}>Por vencer</th>
                    <th className={th}>Destinatarios</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {data.clubs.map((c) => (
                    <tr key={c.clubId} className="border-b border-slate-100 align-top dark:border-slate-800">
                      <td className="py-2.5 pr-3 font-semibold">{c.clubName}</td>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold text-red-600 dark:text-red-400">{c.expired.length}</span>
                        {c.expired.length ? <div className="text-xs text-slate-500 dark:text-slate-400">{c.expired.map((h) => h.name).join(", ")}</div> : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold text-amber-600 dark:text-amber-400">{c.expiring.length}</span>
                        {c.expiring.length ? (
                          <div className="text-xs text-slate-500 dark:text-slate-400">{c.expiring.map((h) => `${h.name} (${fmtDate(h.expires)})`).join(", ")}</div>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {c.recipients.length ? c.recipients.join(", ") : <span className="font-semibold text-red-600 dark:text-red-400">Sin correo: agregue un admin o el correo del club</span>}
                      </td>
                      <td className="py-2.5 text-right">
                        <button type="button" className={ghost} disabled={pending || !data.configured || !c.recipients.length} onClick={() => send(c.clubId, c.clubName)}>
                          Enviar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">Ningún club tiene Coggins vencidos o por vencer en 30 días.</p>
          )}

          <div>
            <h3 className="mb-2 text-sm font-bold">Últimos envíos</h3>
            {data.log.length ? (
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {data.log.map((l, i) => (
                  <li key={i}>
                    <span className="font-mono">{when(l.sent_at)}</span> · {l.club} ·{" "}
                    <span className={l.status === "enviado" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>{l.status}</span> · {l.expired_count} vencidos,{" "}
                    {l.expiring_count} por vencer · {l.trigger === "cron" ? "automático" : "manual"}
                    {l.error ? ` · ${l.error}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">Aún no se ha enviado ningún recordatorio.</p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
