"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseBrowser";
import { Notice, card, ghost, input, label, primary, sectionTitle, th, thead } from "../ui";

type ClubRow = { id: string; name: string };

type ProfileLite = {
  role: string;
};

type HorseRow = {
  id: string;
  name: string;
  microchip: string | null;
  status: string | null;
};

type PreviewRow = {
  id: string;
  batch_id: string;
  storage_path: string;
  raw_horse_name: string | null;
  chip: string | null;
  reg_number: string | null;
  result: string | null;
  test_type: string | null;
  test_date: string | null;
  horse_id: string | null;
  match_kind: string | null;
  candidates: any;
  committed_at: string | null;
};

export default function TestsActions(props: {
  horses: HorseRow[];
  profile: ProfileLite;
  clubs?: ClubRow[];
}) {
  const { horses, profile, clubs = [] } = props;

  const isAdmin = profile?.role === "admin";

  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [storagePath, setStoragePath] = useState<string | null>(null);

  const [selectedClubId, setSelectedClubId] = useState<string>("");
  const [batchId, setBatchId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [batchDate, setBatchDate] = useState<string>("");
  const [manualMatches, setManualMatches] = useState<Record<string, string>>({});



function setManual(rowId: string, horseId: string) {
  setManualMatches((m) => ({ ...m, [rowId]: horseId }));
}

  async function getAccessToken(): Promise<string> {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error(error.message);
    const token = data.session?.access_token;
    if (!token) throw new Error("Not authenticated (missing session access token).");
    return token;
  }

  function requireAdminClubSelected() {
    if (isAdmin && !selectedClubId) {
      throw new Error("Seleccione un club primero.");
    }
  }


 async function uploadPdf(): Promise<string> {
  if (!file) throw new Error("Seleccione un PDF primero.");

  const token = await getAccessToken();

  const form = new FormData();
  form.append("file", file);
  form.append("filename", file.name);

  const res = await fetch("/api/labs/upload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  const out = await res.json();
  if (!res.ok) throw new Error(out?.error ?? "Upload failed.");
  if (!out?.storage_path) throw new Error("Upload succeeded but storage_path missing.");

  return out.storage_path;
}

  async function runPreview(sp: string) {
    requireAdminClubSelected();

    const token = await getAccessToken();

    const res = await fetch("/api/labs/preview-upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        storage_path: sp,
        ...(isAdmin ? { club_id: selectedClubId } : {}),
      }),
    });

    const out = await res.json();
    if (!res.ok) throw new Error(out?.error ?? "Preview failed.");

    const bid: string | null =
      (typeof out?.batch_id === "string" && out.batch_id) ||
      (typeof out?.batchId === "string" && out.batchId) ||
      null;

    const rows: PreviewRow[] = (out?.rows ?? out?.preview ?? []) as PreviewRow[];

    setBatchId(bid);
    setPreview(rows);
    setManualMatches({});

    return out;
  }

  async function commitPreview(bid: string) {
    requireAdminClubSelected();

    const token = await getAccessToken();

    const res = await fetch("/api/labs/commit-preview", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
  	batch_id: bid,
 	overrides: manualMatches,
  	...(isAdmin ? { club_id: selectedClubId } : {}),
	}),
    });

    const out = await res.json();
    if (!res.ok) throw new Error(out?.error ?? "Commit failed.");

    return out;
  }

  async function onUploadAndPreview() {
    try {
      setBusy(true);
      setError(null);
      setDone(null);

      requireAdminClubSelected();

      const sp = await uploadPdf();
      setStoragePath(sp);

      await runPreview(sp);
    } catch (e: any) {
      setError(e?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  }

  async function onCommit() {
    try {
      setBusy(true);
      setError(null);
      setDone(null);

      requireAdminClubSelected();

      if (!batchId) throw new Error("Primero genere la vista previa.");

      const out = await commitPreview(batchId);

      setDone(`Guardado. Leídos: ${out?.parsed ?? "?"} · Asignados: ${out?.matched ?? "?"}`);
      setBatchId(null);
      setPreview([]);
      setManualMatches({});
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Unknown error");
    } finally {
      setBusy(false);
    }
  }

async function applyMissingDateToBatch(dateISO: string) {
  if (!batchId) throw new Error("Missing batch id.");
  if (!dateISO) throw new Error("Seleccione una fecha primero.");

  const token = await getAccessToken();

  const res = await fetch("/api/labs/preview-upload", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      batchId,
      applyMissingDate: dateISO,
      scope: "all",
    }),
  });

  const out = await res.json();
  if (!res.ok) throw new Error(out?.error ?? "Failed to apply date.");

  setPreview((prev) =>
    prev.map((r) => (r.test_date ? r : { ...r, test_date: dateISO }))
  );
}

  const horseName = new Map(horses.map((h) => [h.id, h.name] as const));
  const missingDate = preview.filter((r) => !r.test_date).length;
  const matched = preview.filter((r) => r.horse_id || manualMatches[r.id]).length;

  return (
    <section className={card}>
      <h2 className={sectionTitle}>Importar Coggins SENASICA (PDF)</h2>
      <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Sube el PDF del laboratorio, revisa la vista previa y confirma.</p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {isAdmin ? (
          <label className={label}>
            <span>Club</span>
            <select value={selectedClubId} onChange={(e) => setSelectedClubId(e.target.value)} disabled={busy} className={input + " w-56"}>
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
          <span>Archivo PDF</span>
          <input
            type="file"
            accept="application/pdf"
            disabled={busy}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-300 dark:file:bg-slate-800 dark:file:text-slate-200"
          />
        </label>

        <button type="button" onClick={onUploadAndPreview} disabled={busy || !file || (isAdmin && !selectedClubId)} className={ghost + " py-2"}>
          {busy && !batchId ? "Procesando…" : "Subir y previsualizar"}
        </button>
      </div>

      {error ? (
        <div className="mt-3">
          <Notice ok={false}>{error}</Notice>
        </div>
      ) : null}
      {done ? (
        <div className="mt-3">
          <Notice ok>{done}</Notice>
        </div>
      ) : null}

      {preview.length > 0 ? (
        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="text-sm">
              <span className="font-bold">{preview.length}</span> renglones ·{" "}
              <span className="font-bold text-emerald-600 dark:text-emerald-400">{matched}</span> asignados ·{" "}
              <span className={"font-bold " + (preview.length - matched ? "text-amber-600 dark:text-amber-400" : "")}>{preview.length - matched}</span> sin asignar
              {missingDate ? (
                <>
                  {" "}
                  · <span className="font-bold text-red-600 dark:text-red-400">{missingDate}</span> sin fecha
                </>
              ) : null}
            </div>

            <div className="flex flex-wrap items-end gap-2">
              {missingDate ? (
                <>
                  <label className={label}>
                    <span>Fecha para renglones sin fecha</span>
                    <input type="date" value={batchDate} onChange={(e) => setBatchDate(e.target.value)} disabled={busy} className={input} />
                  </label>
                  <button
                    type="button"
                    disabled={busy || !batchId || !batchDate}
                    className={ghost + " py-2"}
                    onClick={async () => {
                      try {
                        setBusy(true);
                        setError(null);
                        await applyMissingDateToBatch(batchDate);
                      } catch (e: any) {
                        setError(e?.message ?? "Error");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Aplicar fecha
                  </button>
                </>
              ) : null}
              <button type="button" onClick={onCommit} disabled={busy || !batchId || (isAdmin && !selectedClubId)} className={primary}>
                {busy ? "Guardando…" : "Confirmar y guardar"}
              </button>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>Caballo (PDF)</th>
                  <th className={th}>Chip</th>
                  <th className={th}>Folio</th>
                  <th className={th}>Fecha</th>
                  <th className={th}>Caballo asignado</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 200).map((r) => (
                  <tr
                    key={r.id}
                    className={
                      "border-b border-slate-100 dark:border-slate-800 " + (r.horse_id || manualMatches[r.id] ? "" : "bg-amber-50/60 dark:bg-amber-950/30")
                    }
                  >
                    <td className="py-2 pr-3 font-semibold">{r.raw_horse_name ?? ""}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{r.chip ?? ""}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{r.reg_number ?? ""}</td>
                    <td className={"py-2 pr-3 whitespace-nowrap " + (r.test_date ? "" : "font-semibold text-red-600 dark:text-red-400")}>{r.test_date ?? "Sin fecha"}</td>
                    <td className="py-2 pr-3">
                      {r.horse_id ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="font-semibold">{horseName.get(r.horse_id) ?? r.horse_id}</span>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                            {r.match_kind ?? "auto"}
                          </span>
                        </span>
                      ) : (
                        <select value={manualMatches[r.id] ?? ""} onChange={(e) => setManual(r.id, e.target.value)} disabled={busy} className={input + " py-1 text-xs"}>
                          <option value="">— asignar manualmente —</option>
                          {horses.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name}
                              {h.microchip ? ` (${h.microchip})` : ""}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.length > 200 ? <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Mostrando los primeros 200 renglones…</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
