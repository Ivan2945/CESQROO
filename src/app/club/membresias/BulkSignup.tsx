"use client";

import { useMemo, useState, useTransition } from "react";
import type { Membership, Season } from "@/lib/memberships/data";
import { matchName, nameKey, type NameMatch, type NamedItem } from "@/lib/memberships/bulkMatch";
import { bulkRegisterAction, type BulkResult } from "./actions";
import { Notice, TestBadge, card, danger, ghost, input, primary, sectionTitle, th, thead, type TestStatus } from "../ui";

type Pick = { key: string; id: string | null; name: string; kind: NameMatch["kind"]; candidates: NamedItem[] };
type PlanItem = { key: string; rider: Pick; horses: Pick[] };
type Line = { key: string; rider: string; horse: string };

const NEW = "__new__";
let seq = 0;
const uid = () => `k${++seq}`;
const emptyLines = (n: number): Line[] => Array.from({ length: n }, () => ({ key: uid(), rider: "", horse: "" }));

function money(n: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 }).format(n);
}

function KindBadge({ kind }: { kind: NameMatch["kind"] }) {
  if (kind === "new") return <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">Nuevo</span>;
  if (kind === "approx") return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">Verificar</span>;
  if (kind === "ambiguous") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-300">Elegir</span>;
  return null;
}

export default function BulkSignup({
  season,
  clubId,
  roster,
  coggins,
  memberships,
  onDone,
}: {
  season: Season;
  clubId: string;
  roster: { riders: NamedItem[]; horses: NamedItem[]; links: Record<string, string[]> };
  coggins: Record<string, TestStatus>;
  memberships: Membership[];
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"roster" | "paste">("roster");
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [lines, setLines] = useState<Line[]>(() => emptyLines(5));
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [results, setResults] = useState<BulkResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const memberByRider = useMemo(() => new Map(memberships.map((m) => [m.rider_id, m])), [memberships]);
  const riderName = useMemo(() => new Map(roster.riders.map((r) => [r.id, r.name])), [roster.riders]);
  const horseName = useMemo(() => new Map(roster.horses.map((h) => [h.id, h.name])), [roster.horses]);
  const available = roster.riders.filter((r) => !memberByRider.has(r.id));

  function toggleRider(id: string) {
    setSel((s) => {
      const n = { ...s };
      if (n[id]) delete n[id];
      else n[id] = (roster.links[id] ?? []).filter((h) => horseName.has(h));
      return n;
    });
  }

  function toggleHorse(riderId: string, horseId: string) {
    setSel((s) => {
      const cur = s[riderId] ?? [];
      return { ...s, [riderId]: cur.includes(horseId) ? cur.filter((h) => h !== horseId) : [...cur, horseId] };
    });
  }

  function selectAll() {
    if (Object.keys(sel).length === available.length) return setSel({});
    const n: Record<string, string[]> = {};
    for (const r of available) n[r.id] = sel[r.id] ?? (roster.links[r.id] ?? []).filter((h) => horseName.has(h));
    setSel(n);
  }

  function onPaste(idx: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    let rows = text
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.split("\t").map((c) => c.trim()))
      .filter((c) => c.some(Boolean));
    if (rows.length && /jinete|nombre|rider/i.test(rows[0][0] ?? "") && /caballo|horse/i.test(rows[0][1] ?? "")) rows = rows.slice(1);
    const pasted: Line[] = rows.map((c) => ({ key: uid(), rider: c[0] ?? "", horse: c[1] ?? "" }));
    setLines((ls) => {
      const before = ls.slice(0, idx);
      const after = ls.slice(idx + 1).filter((l) => l.rider || l.horse);
      return [...before, ...pasted, ...after, ...emptyLines(2)];
    });
  }

  function setLine(key: string, field: "rider" | "horse", value: string) {
    setLines((ls) => {
      const n = ls.map((l) => (l.key === key ? { ...l, [field]: value } : l));
      return n[n.length - 1].rider || n[n.length - 1].horse ? [...n, ...emptyLines(1)] : n;
    });
  }

  function pickFrom(name: string, items: NamedItem[]): Pick {
    const m = matchName(name, items);
    return { key: uid(), id: m.id, name: name.trim(), kind: m.kind, candidates: m.candidates };
  }

  function review() {
    setError(null);
    let items: PlanItem[] = [];
    if (tab === "roster") {
      items = Object.entries(sel).map(([rid, hs]) => ({
        key: uid(),
        rider: { key: uid(), id: rid, name: riderName.get(rid) ?? "", kind: "exact", candidates: [] },
        horses: hs.map((h) => ({ key: uid(), id: h, name: horseName.get(h) ?? "", kind: "exact" as const, candidates: [] })),
      }));
    } else {
      const groups = new Map<string, PlanItem>();
      for (const l of lines) {
        if (!l.rider.trim()) continue;
        const rp = pickFrom(l.rider, roster.riders);
        const gk = rp.id ? `id:${rp.id}` : `new:${nameKey(l.rider)}`;
        const g = groups.get(gk) ?? { key: uid(), rider: rp, horses: [] };
        if (l.horse.trim()) {
          const hp = pickFrom(l.horse, roster.horses);
          const dupe = g.horses.some((h) => (hp.id ? h.id === hp.id : !h.id && nameKey(h.name) === nameKey(hp.name)));
          if (!dupe) g.horses.push(hp);
        }
        groups.set(gk, g);
      }
      items = [...groups.values()];
    }
    if (!items.length) return setError(tab === "roster" ? "Seleccione al menos un jinete." : "Escriba o pegue al menos un jinete.");
    setPlan(items);
  }

  function updateRider(itemKey: string, value: string) {
    setPlan((p) =>
      p!.map((it) =>
        it.key !== itemKey ? it : { ...it, rider: value === NEW ? { ...it.rider, id: null, kind: "new" } : { ...it.rider, id: value, kind: "exact" } }
      )
    );
  }

  function updateHorse(itemKey: string, horseKey: string, value: string) {
    setPlan((p) =>
      p!.map((it) =>
        it.key !== itemKey
          ? it
          : {
              ...it,
              horses: it.horses.map((h) => (h.key !== horseKey ? h : value === NEW ? { ...h, id: null, kind: "new" } : { ...h, id: value, kind: "exact" })),
            }
      )
    );
  }

  function removeHorse(itemKey: string, horseKey: string) {
    setPlan((p) => p!.map((it) => (it.key !== itemKey ? it : { ...it, horses: it.horses.filter((h) => h.key !== horseKey) })));
  }

  function removeItem(itemKey: string) {
    setPlan((p) => p!.filter((it) => it.key !== itemKey));
  }

  function feeFor(it: PlanItem) {
    const m = it.rider.id ? memberByRider.get(it.rider.id) : undefined;
    const ids = it.horses.filter((h) => !(h.id && m?.horses.some((x) => x.status === "active" && x.horse_id === h.id)));
    if (m) {
      const had = m.horses.filter((x) => x.status === "active").length;
      return Math.max(0, ids.length - (had === 0 && ids.length ? 1 : 0)) * season.extra_horse_fee_mxn;
    }
    return season.signup_fee_mxn + Math.max(0, ids.length - 1) * season.extra_horse_fee_mxn;
  }

  const unresolved = plan ? plan.filter((it) => it.rider.kind === "ambiguous" || it.horses.some((h) => h.kind === "ambiguous")).length : 0;
  const total = plan ? plan.reduce((n, it) => n + feeFor(it), 0) : 0;
  const newRiders = plan ? plan.filter((it) => !it.rider.id).length : 0;
  const newHorses = plan ? new Set(plan.flatMap((it) => it.horses.filter((h) => !h.id).map((h) => nameKey(h.name)))).size : 0;

  function confirm() {
    if (!plan) return;
    setError(null);
    start(async () => {
      const res = await bulkRegisterAction({
        seasonId: season.id,
        clubId,
        items: plan.map((it) => ({
          riderId: it.rider.id,
          riderName: it.rider.name,
          horses: it.horses.map((h) => ({ horseId: h.id, horseName: h.name })),
        })),
      });
      if (!res || !res.ok) return setError(res?.message ?? "Error");
      setResults(res.data);
      setPlan(null);
      setSel({});
      setLines(emptyLines(5));
      onDone();
    });
  }

  function close() {
    setOpen(false);
    setPlan(null);
    setResults(null);
    setError(null);
  }

  if (!open) {
    return (
      <section className={card + " flex flex-wrap items-center justify-between gap-3"}>
        <div>
          <h2 className={sectionTitle}>Inscripción múltiple</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Inscriba muchos jinetes a la vez: elija del roster del club o pegue una lista desde Excel.</p>
        </div>
        <button type="button" className={primary} onClick={() => setOpen(true)}>
          Inscribir varios
        </button>
      </section>
    );
  }

  const option = (items: NamedItem[], cands: NamedItem[]) => {
    const first = cands.filter((c) => items.some((i) => i.id === c.id));
    const rest = items.filter((i) => !first.some((c) => c.id === i.id));
    return [...first.map((c) => ({ ...c, star: true })), ...rest.map((i) => ({ ...i, star: false }))];
  };

  return (
    <section className={card}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className={sectionTitle}>Inscripción múltiple</h2>
        <button type="button" className={ghost} onClick={close} disabled={pending}>
          Cerrar
        </button>
      </div>

      {error ? (
        <div className="mb-3">
          <Notice ok={false}>{error}</Notice>
        </div>
      ) : null}

      {results ? (
        <div className="space-y-3">
          <Notice ok={results.every((r) => r.ok)}>
            {results.filter((r) => r.ok).length} de {results.length} jinetes procesados
            {results.some((r) => r.newRider) ? ` · ${results.filter((r) => r.newRider).length} jinetes nuevos` : ""}
            {results.some((r) => r.newHorses) ? ` · ${results.reduce((n, r) => n + r.newHorses, 0)} caballos nuevos` : ""}.
          </Notice>
          {results.some((r) => !r.ok) ? (
            <ul className="space-y-1 text-sm">
              {results
                .filter((r) => !r.ok)
                .map((r, i) => (
                  <li key={i} className="text-red-700 dark:text-red-400">
                    <b>{r.rider}:</b> {r.message}
                  </li>
                ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className={ghost + " py-2"} onClick={() => setResults(null)}>
              Inscribir más
            </button>
            <button type="button" className={primary} onClick={close}>
              Listo
            </button>
          </div>
        </div>
      ) : plan ? (
        <div className="space-y-4">
          {unresolved ? <Notice ok={false}>Hay {unresolved} renglón(es) con varias coincidencias. Elija la opción correcta para continuar.</Notice> : null}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={thead}>
                  <th className={th}>Jinete</th>
                  <th className={th}>Caballos</th>
                  <th className={th + " text-right"}>Cuota</th>
                  <th className={th}></th>
                </tr>
              </thead>
              <tbody>
                {plan.map((it) => {
                  const member = it.rider.id ? memberByRider.get(it.rider.id) : undefined;
                  return (
                    <tr key={it.key} className="border-b border-slate-100 align-top dark:border-slate-800">
                      <td className="py-2.5 pr-3">
                        {it.rider.kind === "exact" && tab === "roster" ? (
                          <span className="font-semibold">{it.rider.name}</span>
                        ) : (
                          <div className="space-y-1">
                            <select
                              value={it.rider.id ?? (it.rider.kind === "new" ? NEW : "")}
                              onChange={(e) => updateRider(it.key, e.target.value)}
                              className={input + " min-w-56 py-1.5 " + (it.rider.kind === "ambiguous" ? "border-red-400 dark:border-red-600" : "")}
                            >
                              {it.rider.kind === "ambiguous" ? <option value="">— elija —</option> : null}
                              <option value={NEW}>+ Nuevo: {it.rider.name}</option>
                              {option(roster.riders, it.rider.candidates).map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                  {r.star ? " ★" : ""}
                                </option>
                              ))}
                            </select>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <KindBadge kind={it.rider.kind} />
                              {it.rider.kind === "approx" ? <span>escrito: “{it.rider.name}”</span> : null}
                            </div>
                          </div>
                        )}
                        {member ? <div className="mt-1 text-xs font-semibold text-amber-600 dark:text-amber-400">Ya inscrito · solo se agregan caballos</div> : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        {it.horses.length === 0 ? <span className="text-xs text-slate-500 dark:text-slate-400">Sin caballo</span> : null}
                        <div className="space-y-1.5">
                          {it.horses.map((h) => (
                            <div key={h.key} className="flex flex-wrap items-center gap-1.5">
                              {h.kind === "exact" && tab === "roster" ? (
                                <span className="font-semibold">{h.name}</span>
                              ) : (
                                <select
                                  value={h.id ?? (h.kind === "new" ? NEW : "")}
                                  onChange={(e) => updateHorse(it.key, h.key, e.target.value)}
                                  className={input + " min-w-48 py-1 text-xs " + (h.kind === "ambiguous" ? "border-red-400 dark:border-red-600" : "")}
                                >
                                  {h.kind === "ambiguous" ? <option value="">— elija —</option> : null}
                                  <option value={NEW}>+ Nuevo: {h.name}</option>
                                  {option(roster.horses, h.candidates).map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.name}
                                      {x.star ? " ★" : ""}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <KindBadge kind={h.kind} />
                              {h.id ? <TestBadge status={coggins[h.id] ?? "none"} /> : <TestBadge status="none" />}
                              <button type="button" aria-label="Quitar caballo" className="px-1 text-slate-400 hover:text-red-600" onClick={() => removeHorse(it.key, h.key)}>
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-semibold whitespace-nowrap">{money(feeFor(it))}</td>
                      <td className="py-2.5 text-right">
                        <button type="button" aria-label="Quitar jinete" className="px-1 text-slate-400 hover:text-red-600" onClick={() => removeItem(it.key)}>
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              <b>{plan.length}</b> jinetes
              {newRiders ? ` · ${newRiders} nuevos` : ""}
              {newHorses ? ` · ${newHorses} caballos nuevos` : ""} · Total <b>{money(total)}</b>
            </p>
            <div className="flex gap-2">
              <button type="button" className={ghost + " py-2"} onClick={() => setPlan(null)} disabled={pending}>
                Atrás
              </button>
              <button type="button" className={primary} onClick={confirm} disabled={pending || !!unresolved || !plan.length}>
                {pending ? "Inscribiendo…" : `Inscribir ${plan.length} jinetes`}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-1.5">
            {(
              [
                ["roster", `Del roster (${available.length})`],
                ["paste", "Pegar / escribir lista"],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={
                  "rounded-lg px-3 py-1.5 text-sm font-semibold transition " +
                  (tab === k ? "bg-blue-600 text-white" : "border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800")
                }
              >
                {t}
              </button>
            ))}
          </div>

          {tab === "roster" ? (
            available.length ? (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Jinetes activos del club que aún no están inscritos. Sus caballos vinculados se marcan solos.</span>
                  <button type="button" className={ghost} onClick={selectAll}>
                    {Object.keys(sel).length === available.length ? "Quitar todos" : "Seleccionar todos"}
                  </button>
                </div>
                <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                  {available.map((r) => {
                    const on = !!sel[r.id];
                    const linked = (roster.links[r.id] ?? []).filter((h) => horseName.has(h));
                    const extra = (sel[r.id] ?? []).filter((h) => !linked.includes(h));
                    return (
                      <li key={r.id} className={"flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 " + (on ? "bg-blue-50/60 dark:bg-blue-950/30" : "")}>
                        <label className="flex min-w-56 cursor-pointer items-center gap-2 font-semibold">
                          <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={on} onChange={() => toggleRider(r.id)} />
                          {r.name}
                        </label>
                        {on ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[...linked, ...extra].map((h) => {
                              const hOn = sel[r.id]?.includes(h);
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  onClick={() => toggleHorse(r.id, h)}
                                  className={
                                    "rounded-full border px-2.5 py-0.5 text-xs font-semibold transition " +
                                    (hOn
                                      ? "border-blue-600 bg-blue-600 text-white"
                                      : "border-slate-300 text-slate-500 line-through dark:border-slate-600 dark:text-slate-400")
                                  }
                                >
                                  {horseName.get(h)}
                                </button>
                              );
                            })}
                            <select
                              value=""
                              onChange={(e) => e.target.value && toggleHorse(r.id, e.target.value)}
                              className={input + " w-auto py-0.5 text-xs"}
                            >
                              <option value="">+ caballo…</option>
                              {roster.horses
                                .filter((h) => !sel[r.id]?.includes(h.id) && !linked.includes(h.id))
                                .map((h) => (
                                  <option key={h.id} value={h.id}>
                                    {h.name}
                                  </option>
                                ))}
                            </select>
                            {!sel[r.id]?.length ? <span className="text-xs text-slate-500 dark:text-slate-400">sin caballo</span> : null}
                          </div>
                        ) : linked.length ? (
                          <span className="text-xs text-slate-500 dark:text-slate-400">{linked.map((h) => horseName.get(h)).join(", ")}</span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">Todos los jinetes activos del club ya están inscritos. Use la pestaña “Pegar / escribir lista” para jinetes nuevos.</p>
            )
          ) : (
            <div>
              <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                Copie dos columnas de Excel (Nombre completo · Caballo) y péguelas en el primer renglón. Un jinete con dos caballos va en dos renglones. Deje el caballo vacío si no trae.
              </p>
              <div className="grid grid-cols-[2rem_1fr_1fr] gap-2 text-sm">
                <span />
                <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Nombre completo</span>
                <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Caballo</span>
                {lines.map((l, i) => (
                  <div key={l.key} className="contents">
                    <span className="self-center text-right text-xs text-slate-400">{i + 1}</span>
                    <input value={l.rider} onChange={(e) => setLine(l.key, "rider", e.target.value)} onPaste={(e) => onPaste(i, e)} className={input + " py-1.5"} />
                    <input value={l.horse} onChange={(e) => setLine(l.key, "horse", e.target.value)} onPaste={(e) => onPaste(i, e)} className={input + " py-1.5"} />
                  </div>
                ))}
              </div>
              <button type="button" className={danger + " mt-2"} onClick={() => setLines(emptyLines(5))}>
                Limpiar lista
              </button>
            </div>
          )}

          <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-700">
            <button type="button" className={primary} onClick={review}>
              Revisar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
