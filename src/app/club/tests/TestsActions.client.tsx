"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  commitCogginsAction,
  createHorseFromRowAction,
  discardBatchAction,
  previewCogginsAction,
  setBatchDateAction,
  setRowHorseAction,
  type CommitSummary,
  type ImportBatch,
  type ImportRow,
} from "./import-actions";
import { Notice, card, danger, fmtDate, ghost, input, label, primary, sectionTitle, th, thead } from "../ui";

type Horse = { id: string; name: string; microchip: string | null; status: string | null; club_id: string };
type Club = { id: string; name: string };

const FLAG: Record<string, { text: string; cls: string; title: string }> = {
  chip_aprox: {
    text: "Chip aprox.",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    title: "El chip del PDF difiere en 1–2 dígitos del registrado (posible error de lectura). Verifique.",
  },
  nombre_aprox: {
    text: "Nombre aprox.",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    title: "Coincidencia por nombre parecido. Verifique que sea el caballo correcto.",
  },
  chip_distinto: {
    text: "Chip distinto",
    cls: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
    title: "El nombre coincide pero el chip registrado es distinto al del PDF.",
  },
  ya_registrado: {
    text: "Ya registrado",
    cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
    title: "Este folio ya existe en el sistema. Guardarlo de nuevo no duplica nada.",
  },
  sin_resultado: {
    text: "Sin resultado",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    title: "No se pudo leer NEGATIVO/POSITIVO. Revise el PDF.",
  },
};

function ResultBadge({ result }: { result: string | null }) {
  if (result === "POSITIVO") return <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">POSITIVO</span>;
  if (result === "NEGATIVO")
    return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">Negativo</span>;
  return <span className="text-xs text-slate-400">—</span>;
}

export default function CogginsImport({
  isAdmin,
  clubs,
  defaultClubId,
  horses: initialHorses,
}: {
  isAdmin: boolean;
  clubs: Club[];
  defaultClubId: string;
  horses: Horse[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [clubId, setClubId] = useState(defaultClubId);
  const [file, setFile] = useState<File | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [extraHorses, setExtraHorses] = useState<Horse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CommitSummary | null>(null);
  const [date, setDate] = useState("");
  const [pending, start] = useTransition();
  const [busyRow, setBusyRow] = useState<string | null>(null);

  const horses = useMemo(() => {
    const cid = batch?.clubId ?? clubId;
    const byId = new Map<string, Horse>();
    for (const h of [...(batch?.horses ?? initialHorses), ...extraHorses]) if (h.club_id === cid) byId.set(h.id, h);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [initialHorses, extraHorses, batch?.horses, batch?.clubId, clubId]);
  const horseName = useMemo(() => new Map(horses.map((h) => [h.id, h.name])), [horses]);

  const rows = batch?.rows ?? [];
  const ready = rows.filter((r) => r.horse_id && r.test_date);
  const pendingRows = rows.filter((r) => !r.horse_id);
  const review = rows.filter((r) => r.horse_id && r.flags.some((f) => f === "chip_aprox" || f === "nombre_aprox" || f === "chip_distinto"));
  const positives = rows.filter((r) => r.result === "POSITIVO");
  const usedHorse = new Map<string, number>();
  for (const r of rows) if (r.horse_id) usedHorse.set(r.horse_id, (usedHorse.get(r.horse_id) ?? 0) + 1);

  function replaceRow(row: ImportRow) {
    setBatch((b) => (b ? { ...b, rows: b.rows.map((r) => (r.id === row.id ? row : r)) } : b));
  }

  function reset() {
    setBatch(null);
    setFile(null);
    setError(null);
    setDate("");
  }

  function read() {
    setError(null);
    setDone(null);
    if (!file) return setError("Seleccione el PDF.");
    if (isAdmin && !clubId) return setError("Seleccione un club.");
    const fd = new FormData();
    fd.set("file", file);
    if (isAdmin) fd.set("club_id", clubId);
    start(async () => {
      const res = await previewCogginsAction(fd);
      if (!res.ok) return setError(res.message);
      setBatch(res.data);
      setDate(res.data.testDate ?? "");
    });
  }

  async function assign(row: ImportRow, horseId: string) {
    setBusyRow(row.id);
    setError(null);
    const res = await setRowHorseAction(row.id, horseId || null);
    setBusyRow(null);
    if (!res.ok) return setError(res.message);
    replaceRow(res.data);
  }

  async function createHorse(row: ImportRow) {
    setBusyRow(row.id);
    setError(null);
    const res = await createHorseFromRowAction(row.id);
    setBusyRow(null);
    if (!res.ok) return setError(res.message);
    setExtraHorses((x) => [...x, { ...res.data.horse, club_id: res.data.row.club_id }]);
    replaceRow(res.data.row);
  }

  function applyDate() {
    if (!batch || !date) return;
    start(async () => {
      const res = await setBatchDateAction(batch.batchId, date);
      if (!res.ok) return setError(res.message);
      setBatch((b) => (b ? { ...b, testDate: date, rows: b.rows.map((r) => ({ ...r, test_date: date })) } : b));
    });
  }

  function discard() {
    if (!batch) return;
    start(async () => {
      await discardBatchAction(batch.batchId);
      reset();
    });
  }

  function commit() {
    if (!batch) return;
    setError(null);
    start(async () => {
      const res = await commitCogginsAction(batch.batchId);
      if (!res.ok) return setError(res.message);
      setDone(res.data);
      reset();
      router.refresh();
    });
  }

  if (!open && !batch) {
    return (
      <section className={card + " flex flex-wrap items-center justify-between gap-3"}>
        <div>
          <h2 className={sectionTitle}>Importar resultados de SENASICA</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Sube el informe en PDF y el sistema asigna cada resultado a su caballo.</p>
          {done ? (
            <div className="mt-3">
              <DoneNotice s={done} />
            </div>
          ) : null}
        </div>
        <button type="button" className={primary} onClick={() => setOpen(true)}>
          Importar PDF
        </button>
      </section>
    );
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={sectionTitle}>Importar resultados de SENASICA</h2>
          <Steps step={batch ? 2 : 1} />
        </div>
        {!batch ? (
          <button type="button" className={ghost} onClick={() => setOpen(false)} disabled={pending}>
            Cerrar
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3">
          <Notice ok={false}>{error}</Notice>
        </div>
      ) : null}

      {!batch ? (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          {isAdmin ? (
            <label className={label}>
              <span>Club</span>
              <select value={clubId} onChange={(e) => setClubId(e.target.value)} disabled={pending} className={input + " w-56"}>
                <option value="">Seleccione club…</option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={label}>
            <span>Informe de resultados (PDF)</span>
            <input
              type="file"
              accept="application/pdf"
              disabled={pending}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-300 dark:file:bg-slate-800 dark:file:text-slate-200"
            />
          </label>
          <button type="button" className={primary} onClick={read} disabled={pending || !file || (isAdmin && !clubId)}>
            {pending ? "Leyendo PDF…" : "Leer PDF"}
          </button>
          {pending ? <p className="w-full text-xs text-slate-500 dark:text-slate-400">Esto puede tardar hasta 30 segundos.</p> : null}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Info label="Orden de servicio" value={batch.ordenServicio ?? "—"} />
            <Info label="Caballos en el PDF" value={String(rows.length)} />
            <Info label="Asignados" value={`${rows.length - pendingRows.length} de ${rows.length}`} tone={pendingRows.length ? "amber" : "green"} />
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Fecha de resultado</div>
              {batch.testDate ? (
                <div className="mt-1 text-lg font-bold">{fmtDate(batch.testDate)}</div>
              ) : (
                <div className="mt-1 flex gap-2">
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input + " py-1"} />
                  <button type="button" className={ghost} onClick={applyDate} disabled={!date || pending}>
                    Aplicar
                  </button>
                </div>
              )}
            </div>
          </div>

          {batch.alreadyImported ? <Notice ok={false}>Este PDF ya fue importado antes. Guardarlo de nuevo no duplica resultados.</Notice> : null}
          {batch.pagesTotal && batch.pagesRead < batch.pagesTotal ? (
            <Notice ok={false}>
              Solo se leyeron {batch.pagesRead} de {batch.pagesTotal} páginas. Puede que falten caballos: revise el PDF.
            </Notice>
          ) : null}
          {!batch.testDate ? <Notice ok={false}>No se encontró la fecha de resultado. Indíquela arriba antes de guardar.</Notice> : null}
          {positives.length ? (
            <Notice ok={false}>
              <b>
                {positives.length} resultado{positives.length > 1 ? "s" : ""} POSITIVO{positives.length > 1 ? "S" : ""}
              </b>{" "}
              ({positives.map((p) => p.raw_horse_name).join(", ")}). Se guardará{positives.length > 1 ? "n" : ""} como Positivo y no contará como Coggins vigente.
            </Notice>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>En el PDF</th>
                  <th className={th}>Chip</th>
                  <th className={th}>Folio</th>
                  <th className={th}>Resultado</th>
                  <th className={th}>Caballo del club</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const dup = r.horse_id ? (usedHorse.get(r.horse_id) ?? 0) > 1 : false;
                  const options = [...new Set([...(r.horse_id ? [r.horse_id] : []), ...(r.candidates ?? []).map((c) => c.id), ...horses.map((h) => h.id)])];
                  return (
                    <tr
                      key={r.id}
                      className={
                        "border-b border-slate-100 align-top dark:border-slate-800 " +
                        (r.result === "POSITIVO" ? "bg-red-50 dark:bg-red-950/40" : !r.horse_id ? "bg-amber-50/60 dark:bg-amber-950/30" : "")
                      }
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{r.raw_horse_name ?? "(sin nombre)"}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{[r.sex, r.age != null ? `${r.age} años` : null, r.breed].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{r.chip ?? "—"}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{r.reg_number ?? "—"}</td>
                      <td className="py-2.5 pr-3">
                        <ResultBadge result={r.result} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={r.horse_id ?? ""}
                            onChange={(e) => assign(r, e.target.value)}
                            disabled={busyRow === r.id || pending}
                            className={input + " min-w-48 py-1.5 " + (!r.horse_id ? "border-amber-400 dark:border-amber-600" : "")}
                          >
                            <option value="">{r.match_kind === "ambiguous" ? "— varias coincidencias, elija —" : "— sin asignar —"}</option>
                            {options.map((id) => (
                              <option key={id} value={id}>
                                {horseName.get(id) ?? r.candidates?.find((c) => c.id === id)?.name ?? "Caballo asignado"}
                                {r.candidates?.some((c) => c.id === id) ? " ★" : ""}
                              </option>
                            ))}
                          </select>
                          {!r.horse_id && r.raw_horse_name ? (
                            <button type="button" className={ghost} onClick={() => createHorse(r)} disabled={busyRow === r.id || pending}>
                              {busyRow === r.id ? "Creando…" : "+ Crear caballo"}
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.flags
                            .filter((f) => FLAG[f])
                            .map((f) => (
                              <span key={f} title={FLAG[f].title} className={"cursor-help rounded-full px-2 py-0.5 text-[11px] font-semibold " + FLAG[f].cls}>
                                {FLAG[f].text}
                              </span>
                            ))}
                          {dup ? (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-300">
                              Caballo repetido
                            </span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Se guardarán <b>{ready.length}</b> resultado{ready.length === 1 ? "" : "s"}
              {pendingRows.length ? (
                <>
                  {" "}
                  · <b className="text-amber-600 dark:text-amber-400">{pendingRows.length}</b> sin asignar se omitirán
                </>
              ) : null}
              {review.length ? (
                <>
                  {" "}
                  · <b className="text-amber-600 dark:text-amber-400">{review.length}</b> por verificar
                </>
              ) : null}
            </p>
            <div className="flex gap-2">
              <button type="button" className={danger + " py-2"} onClick={discard} disabled={pending}>
                Descartar
              </button>
              <button type="button" className={primary} onClick={commit} disabled={pending || !ready.length}>
                {pending ? "Guardando…" : `Guardar ${ready.length} Coggins`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  const item = (n: number, text: string) => (
    <span className={"flex items-center gap-1.5 " + (step >= n ? "text-blue-700 dark:text-blue-400" : "text-slate-400 dark:text-slate-500")}>
      <span
        className={
          "grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold " +
          (step >= n ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400")
        }
      >
        {n}
      </span>
      {text}
    </span>
  );
  return (
    <div className="mt-2 flex items-center gap-3 text-xs font-semibold">
      {item(1, "Subir PDF")}
      <span className="text-slate-300 dark:text-slate-600">→</span>
      {item(2, "Revisar")}
      <span className="text-slate-300 dark:text-slate-600">→</span>
      {item(3, "Guardar")}
    </div>
  );
}

function Info({ label: l, value, tone }: { label: string; value: string; tone?: "amber" | "green" }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{l}</div>
      <div
        className={
          "mt-1 text-lg font-bold " + (tone === "amber" ? "text-amber-600 dark:text-amber-400" : tone === "green" ? "text-emerald-600 dark:text-emerald-400" : "")
        }
      >
        {value}
      </div>
    </div>
  );
}

function DoneNotice({ s }: { s: CommitSummary }) {
  return (
    <Notice ok={!s.positives}>
      Guardados {s.saved} Coggins
      {s.renewed ? ` (${s.renewed} renovados)` : ""}
      {s.older ? ` · ${s.older} omitidos por ser más antiguos que el vigente` : ""}
      {s.skipped ? ` · ${s.skipped} sin asignar omitidos` : ""}
      {s.positives ? ` · ${s.positives} POSITIVO(S) registrados` : ""}.
    </Notice>
  );
}
