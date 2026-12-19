"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { LinkSummary } from "@/lib/catalog/link";
import { confirmReviewsAction, connectAllAction, createNewFromReviewAction, ignoreReviewsAction, relinkReviewAction } from "./actions";

export type Option = { id: string; label: string; club?: string | null };
export type ReviewItem = {
  id: string;
  kind: "club" | "rider" | "horse";
  reason: "new" | "approx" | "other_club" | "ambiguous";
  typed: string;
  clubId: string | null;
  clubName: string | null;
  target: string | null;
  targetId: string | null;
  createdRecord: boolean;
  candidates: string[];
};

const card = "rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900";
const input =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const primary = "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
const ghost =
  "rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800";

const REASON: Record<ReviewItem["reason"], { text: string; cls: string; help: string }> = {
  new: { text: "Nuevo", cls: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300", help: "No existía: se creó un registro nuevo." },
  approx: { text: "Parecido", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300", help: "Se conectó al nombre más parecido." },
  other_club: { text: "Otro club", cls: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300", help: "Se conectó a un registro con el mismo nombre en otro club." },
  ambiguous: { text: "Elegir", cls: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300", help: "Hay varias coincidencias: elija una o cree uno nuevo." },
};

const TABS: { key: ReviewItem["kind"]; label: string }[] = [
  { key: "club", label: "Clubes" },
  { key: "rider", label: "Jinetes" },
  { key: "horse", label: "Caballos" },
];

export default function ReviewClient({
  items,
  riderOptions,
  horseOptions,
  clubOptions,
  labels,
}: {
  items: ReviewItem[];
  riderOptions: Option[];
  horseOptions: Option[];
  clubOptions: Option[];
  labels: Record<string, string>;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ReviewItem["kind"]>(() => (items.some((i) => i.kind === "club") ? "club" : items.some((i) => i.kind === "rider") ? "rider" : "horse"));
  const [reason, setReason] = useState<ReviewItem["reason"] | "">("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [query, setQuery] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [summary, setSummary] = useState<LinkSummary | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.key, items.filter((i) => i.kind === t.key).length])), [items]);
  const visible = items.filter((i) => i.kind === tab && (!reason || i.reason === reason));

  function done(res: { ok: boolean; message?: string }) {
    setMsg({ ok: res.ok, text: res.message ?? (res.ok ? "Listo." : "Error") });
    if (res.ok) {
      setSel(new Set());
      router.refresh();
    }
  }

  function connectAll() {
    setMsg(null);
    start(async () => {
      const res = await connectAllAction();
      if (res.ok) setSummary(res.data);
      done(res.ok ? { ok: true, message: "Catálogo conectado." } : res);
    });
  }

  function autoPick(it: ReviewItem) {
    if (it.targetId) return "";
    const c = it.candidates.filter((x) => x !== it.targetId);
    return c.length === 1 ? c[0] : "";
  }

  function chosen(it: ReviewItem) {
    return choice[it.id] ?? autoPick(it);
  }

  function confirm(ids: string[]) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const plain: string[] = [];
    const moves: { id: string; target: string }[] = [];
    for (const id of ids) {
      const it = byId.get(id);
      if (!it) continue;
      const t = chosen(it);
      if (t && t !== it.targetId) moves.push({ id, target: t });
      else if (it.targetId) plain.push(id);
    }
    start(async () => {
      let n = 0;
      const errors: string[] = [];
      if (plain.length) {
        const res = await confirmReviewsAction(plain);
        if (res.ok) n += res.data;
        else errors.push(res.message);
      }
      for (const m of moves) {
        const res = await relinkReviewAction(m.id, m.target);
        if (res.ok) n += 1;
        else if (!res.message.includes("ya fue revisado")) errors.push(res.message);
      }
      done(errors.length ? { ok: n > 0, message: `${n} conectados · ${errors.length} con error: ${errors[0]}` } : { ok: true, message: `${n} conectados.` });
    });
  }

  async function relink(it: ReviewItem) {
    const target = chosen(it);
    if (!target) return;
    setBusy(it.id);
    done(await relinkReviewAction(it.id, target));
    setBusy(null);
  }

  async function createNew(it: ReviewItem) {
    setBusy(it.id);
    done(await createNewFromReviewAction(it.id));
    setBusy(null);
  }

  function listFor(kind: ReviewItem["kind"]) {
    return kind === "club" ? clubOptions : kind === "rider" ? riderOptions : horseOptions;
  }

  function labelOf(it: ReviewItem, id: string) {
    return listFor(it.kind).find((o) => o.id === id)?.label ?? labels[id] ?? id;
  }

  function pickByText(it: ReviewItem, text: string) {
    setQuery((q) => ({ ...q, [it.id]: text }));
    const hit = listFor(it.kind).find((o) => o.label === text);
    setChoice((c) => ({ ...c, [it.id]: hit ? hit.id : "" }));
  }

  function pickId(it: ReviewItem, id: string) {
    setChoice((c) => ({ ...c, [it.id]: id }));
    setQuery((q) => ({ ...q, [it.id]: labelOf(it, id) }));
  }

  async function ignore(it: ReviewItem) {
    setBusy(it.id);
    done(await ignoreReviewsAction([it.id]));
    setBusy(null);
  }

  const confirmable = visible.filter((i) => i.targetId || chosen(i));

  return (
    <div className="mx-auto max-w-6xl space-y-5 text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Por revisar</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Conexiones automáticas entre las inscripciones a shows y los registros de clubes, jinetes y caballos. Nada en el show espera esta revisión.
          </p>
        </div>
        <button type="button" className={ghost + " py-2"} onClick={connectAll} disabled={pending} title="Conecta todo el catálogo de shows con los registros de clubes. Seguro de repetir.">
          {pending ? "Conectando…" : "Conectar todo"}
        </button>
      </div>

      {msg ? (
        <div
          className={
            "rounded-lg px-3 py-2 text-sm " +
            (msg.ok ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300")
          }
        >
          {msg.text}
          {summary ? (
            <span>
              {" "}
              Clubes: {summary.club.linked} conectados ({summary.club.created} nuevos) · Jinetes: {summary.rider.linked} ({summary.rider.created} nuevos) · Caballos:{" "}
              {summary.horse.linked} ({summary.horse.created} nuevos).
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setSel(new Set());
            }}
            className={
              "rounded-lg px-3 py-1.5 text-sm font-semibold transition " +
              (tab === t.key ? "bg-blue-600 text-white" : "border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800")
            }
          >
            {t.label} · {counts[t.key] ?? 0}
          </button>
        ))}
        <select value={reason} onChange={(e) => setReason(e.target.value as ReviewItem["reason"] | "")} className={input + " ml-auto"}>
          <option value="">Todos los motivos</option>
          {(Object.keys(REASON) as ReviewItem["reason"][]).map((k) => (
            <option key={k} value={k}>
              {REASON[k].text}
            </option>
          ))}
        </select>
      </div>

      <datalist id="dl-club">
        {clubOptions.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>
      <datalist id="dl-rider">
        {riderOptions.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>
      <datalist id="dl-horse">
        {horseOptions.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>

      <section className={card}>
        {tab !== "club" && counts.club ? (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            Conviene revisar primero los clubes: los jinetes y caballos se conectan dentro del club de su inscripción.
          </p>
        ) : null}
        {visible.length ? (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  className="accent-blue-600"
                  checked={confirmable.length > 0 && confirmable.every((i) => sel.has(i.id))}
                  onChange={(e) => setSel(e.target.checked ? new Set(confirmable.map((i) => i.id)) : new Set())}
                />
                Seleccionar todos los que tienen conexión
              </label>
              <button type="button" className={primary} disabled={pending || !sel.size} onClick={() => confirm([...sel])}>
                Confirmar {sel.size || ""} seleccionados
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th className="w-6 py-2"></th>
                    <th className="py-2 pr-3">Escrito en la inscripción</th>
                    <th className="py-2 pr-3">Motivo</th>
                    <th className="py-2 pr-3">Conectado a</th>
                    <th className="py-2">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((it) => (
                    <tr key={it.id} className="border-b border-slate-100 align-top dark:border-slate-800">
                      <td className="py-2.5">
                        {it.targetId || chosen(it) ? (
                          <input
                            type="checkbox"
                            className="accent-blue-600"
                            checked={sel.has(it.id)}
                            onChange={(e) =>
                              setSel((s) => {
                                const n = new Set(s);
                                if (e.target.checked) n.add(it.id);
                                else n.delete(it.id);
                                return n;
                              })
                            }
                          />
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{it.typed}</div>
                        {it.clubName ? <div className="text-xs text-slate-500 dark:text-slate-400">{it.clubName}</div> : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span title={REASON[it.reason].help} className={"cursor-help whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + REASON[it.reason].cls}>
                          {REASON[it.reason].text}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        {it.target ? <span>{it.target}</span> : <span className="text-xs font-semibold text-red-600 dark:text-red-400">Sin conectar</span>}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.targetId ? (
                            <button type="button" className={ghost} disabled={busy === it.id || pending} onClick={() => confirm([it.id])}>
                              Confirmar
                            </button>
                          ) : null}
                          <input
                            list={`dl-${it.kind}`}
                            value={query[it.id] ?? (autoPick(it) ? labelOf(it, autoPick(it)) : "")}
                            onChange={(e) => pickByText(it, e.target.value)}
                            placeholder={it.targetId ? "Buscar en todos los clubes…" : "Buscar a quién conectar…"}
                            className={input + " w-72 text-xs" + (chosen(it) ? " border-blue-500" : "")}
                          />
                          <button type="button" className={ghost} disabled={!chosen(it) || busy === it.id || pending} onClick={() => relink(it)}>
                            {it.createdRecord ? "Fusionar" : "Usar"}
                          </button>
                          {!it.createdRecord ? (
                            <button type="button" className={ghost} disabled={busy === it.id || pending} onClick={() => createNew(it)}>
                              + Crear nuevo
                            </button>
                          ) : null}
                          <button type="button" className={ghost + " text-slate-500"} disabled={busy === it.id || pending} onClick={() => ignore(it)} title="Quitar de la lista sin cambiar nada">
                            Ignorar
                          </button>
                        </div>
                        {it.candidates.filter((c) => c !== it.targetId).length ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {it.candidates
                              .filter((c) => c !== it.targetId)
                              .map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => pickId(it, c)}
                                  className={
                                    "rounded-full border px-2 py-0.5 text-[11px] font-semibold " +
                                    (chosen(it) === c
                                      ? "border-blue-600 bg-blue-600 text-white"
                                      : "border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800")
                                  }
                                >
                                  ★ {labelOf(it, c)}
                                </button>
                              ))}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500 dark:text-slate-400">Nada pendiente en esta pestaña.</p>
        )}
      </section>
    </div>
  );
}
