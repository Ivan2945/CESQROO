"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Combobox } from "@/app/signup/[slug]/Combobox";
import {
  scoreClass,
  classPoints,
  parseFaultShorthand,
  hasFallMarker,
  classFormatFromSetup,
  paramsForSection,
  defaultFormatForHeight,
  buildStartList,
  formatHasSecondRound,
  formatHasSecondStatus,
  formatHasSession,
  type ScoreInput,
  type ScoredRow,
  type Status,
} from "@/lib/scoring";
import {
  saveBootstrap,
  loadBootstrap,
  refreshBootstrap,
  seedResults,
  loadResults,
  putResult,
  putNewEntry,
  flushQueue,
  queueSize,
  type BootstrapData,
  type ResultRow,
} from "@/lib/scoring/store";
import { activeById, resultsByKey, classCount, type CountEntry, type CountResult, type CountSetup } from "@/lib/events/classCounts";
import { activeHeightsForDay, dayHeightOrder, mixedSectionsFor, type MixedSection } from "@/lib/events/config";
import { FarmtekPanel } from "./FarmtekPanel";

const STATUSES = ["OK", "NP", "EL", "RT", "FC", "T"];
const FORMAT_LABELS: Record<string, string> = {
  participation: "Participación (todos 1º)",
  time_only: "Contra reloj (solo tiempo)",
  table_a: "Table A (sin desempate)",
  table_a_jo: "Table A con desempate",
  two_phase: "Two-Phase normal",
  two_phase_special: "Two-Phase Special",
  optimum_window: "Optimum con límites",
  optimum_two_round: "FEM 7.4 (2 rondas)",
  table_c: "Table C",
};
const FORMAT_KINDS = Object.keys(FORMAT_LABELS);

const num = (v: string) => (v.trim() === "" ? null : Number(v));
const ceilTA = (d: number, c: number) => (d > 0 && c > 0 ? Math.ceil((d / c) * 60) : 0);
const p2 = (v: number | null | undefined) => (v == null ? "—" : Math.round(v * 100) / 100);
const t2fmt = (v: number | null | undefined) => (v == null ? "—" : Number(v).toFixed(2));

// Result cell "faults // time" (expands to "total (obst+tiempo) // time" when
// there are time penalties), mirroring the public results view.
function rCell(jump: number | null, timePen: number | null, time: number | null) {
  if (jump == null && time == null) return "—";
  const tp = timePen ?? 0;
  const j = jump ?? 0;
  const total = j + tp;
  const tStr = time == null ? "—" : t2fmt(time);
  return tp > 0 ? `${total} (${j}+${tp}) // ${tStr}` : `${total} // ${tStr}`;
}
// Difference cell "faults // diff" (ideal-time / FEM 7.4).
function rDiffCell(jump: number | null, diff: number | null) {
  if (diff == null) return "—";
  return `${jump ?? 0} // ${t2fmt(diff)}`;
}

type Row = {
  entryId: string; no: number | string; rider: string; horse: string; section: string; club?: string;
  f1: string; t1: string; status1: string;
  f2: string; t2: string; status2: string;
  scored: boolean; committed: boolean; ext?: boolean; cancelled?: boolean; lateCancel?: boolean;
};

// Sensible starting params per format (seconds + dist/cad for the helpers).
function defaultParams(format: string): Record<string, number> {
  switch (format) {
    case "table_a": return { taSec_d: 500, taSec_c: 350, taSec: ceilTA(500, 350) };
    case "table_a_jo": return { taSec_d: 500, taSec_c: 350, taSec: ceilTA(500, 350), joTaSec_d: 350, joTaSec_c: 375, joTaSec: ceilTA(350, 375) };
    case "two_phase":
    case "two_phase_special": return { ta1Sec_d: 450, ta1Sec_c: 350, ta1Sec: ceilTA(450, 350), ta2Sec_d: 300, ta2Sec_c: 375, ta2Sec: ceilTA(300, 375) };
    case "optimum_window": return { opt_d: 460, opt_c: 325, opt_o: 25, lowerSec: ceilTA(460, 350), optimumSec: ceilTA(460, 325), upperSec: ceilTA(460, 300) };
    case "table_c": return { tc_d: 550, faultSeconds: 4 };
    default: return {};
  }
}

const MIXED_TA_KEYS: Record<string, string[]> = {
  table_a: ["taSec"],
  table_a_jo: ["taSec", "joTaSec"],
  two_phase: ["ta1Sec", "ta2Sec"],
  two_phase_special: ["ta1Sec", "ta2Sec"],
};

function recalcMixed(p: Record<string, number>, key: string, mixed: MixedSection[]): Record<string, number> {
  const next = { ...p };
  const d = next[`${key}_d`] ?? 0;
  mixed.forEach((m, i) => {
    const c = next[`${key}_c@${m.section}`] ?? m.speed;
    next[`${key}_c@${m.section}`] = c;
    next[`${key}@${m.section}`] = ceilTA(d, c);
    if (i === 0) { next[`${key}_c`] = c; next[key] = next[`${key}@${m.section}`]; }
  });
  return next;
}

function withMixedDefaults(format: string, p: Record<string, number>, mixed: MixedSection[]): Record<string, number> {
  if (mixed.length < 2) return p;
  let next = p;
  for (const key of MIXED_TA_KEYS[format] ?? []) {
    if (mixed.every((m) => next[`${key}@${m.section}`] != null)) continue;
    next = recalcMixed(next, key, mixed);
  }
  return next;
}

export default function ScoringClient({ slug, eventName }: { slug: string; eventName: string }) {
  const [boot, setBoot] = useState<BootstrapData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sel, setSel] = useState<{ height: string; day: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  // ---- Bootstrap: network first, fall back to cached snapshot ----
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/events/${slug}/scoring/bootstrap`, { cache: "no-store" });
        if (!res.ok) throw new Error((await res.json()).error || "Error");
        const data = (await res.json()) as BootstrapData;
        if (!alive) return;
        await saveBootstrap(slug, data);
        await seedResults(slug, data.results);
        setBoot(data);
        setOffline(false);
      } catch {
        const cached = await loadBootstrap(slug);
        if (!alive) return;
        if (cached) { setBoot(cached); setOffline(true); }
        else setLoadErr("Sin conexión y sin datos guardados. Abra esta página una vez con internet.");
      }
      setPending(await queueSize(slug));
    })();
    return () => { alive = false; };
  }, [slug]);

  // ---- Periodic + event-driven sync ----
  const doSync = useCallback(async () => {
    const r = await flushQueue(slug);
    setOffline(r.status === "offline");
    setSyncError(r.status === "error" ? (r.message || "No se pudo sincronizar.") : null);
    setPending(r.pending);
  }, [slug]);

  // Pull the latest roster/draw from the server (e.g. after late Training/FC
  // sign-ups during a class). Merge-safe: never wipes scores entered offline.
  const doRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await refreshBootstrap(slug);
      if (data) {
        setBoot(data);
        setOffline(false);
        setRefreshTick((t) => t + 1); // remount the open class so new binomios appear
      } else {
        // Only truly offline flips the badge; a server error shouldn't.
        setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
      }
      setPending(await queueSize(slug));
    } finally {
      setRefreshing(false);
    }
  }, [slug]);
  useEffect(() => {
    const on = () => { setOffline(false); doSync(); };
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const t = setInterval(doSync, 15000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(t); };
  }, [doSync]);

  if (loadErr) return <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{loadErr}</p>;
  if (!boot) return <p className="mt-6 text-slate-500">Cargando…</p>;

  return (
    <div className="mt-3">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-slate-900">Calificación · {eventName}</h1>
        <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold " + (offline ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800")}>
          {offline ? "Sin conexión" : "En línea"}
        </span>
        {pending > 0 && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">{pending} por sincronizar</span>}
        {syncError && !offline && <span title={syncError} className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">Error al sincronizar</span>}
        <button onClick={doSync} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700">Sincronizar</button>
        <button onClick={doRefresh} disabled={refreshing} className="rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 disabled:opacity-50">
          {refreshing ? "Actualizando…" : "Actualizar lista"}
        </button>
      </div>

      {!sel ? (
        <ClassPicker boot={boot} onPick={(height, day) => setSel({ height, day })} />
      ) : (
        <ClassScoring
          key={`${sel.height}|${sel.day}|${refreshTick}`}
          slug={slug}
          boot={boot}
          height={sel.height}
          day={sel.day}
          onBack={() => setSel(null)}
          onSetupSaved={(b) => setBoot({ ...b })}
        />
      )}
    </div>
  );
}

// ---- Category / day picker --------------------------------------------------
function ClassPicker({ boot, onPick }: { boot: BootstrapData; onPick: (h: string, d: string) => void }) {
  const { config, entries } = boot;
  const countEntries: CountEntry[] = entries.map((e) => ({
    id: e.id, height: e.height, days: e.days ?? null, status: e.cancelled ? "cancelled" : "active",
  }));
  const active = activeById(countEntries);
  const byKey = resultsByKey(boot.results as unknown as CountResult[]);
  const countFor = (h: string, d: string) => {
    const setup = boot.setups.find((s) => s.height === h && s.day === d) as CountSetup | undefined;
    return classCount(d, h, active, countEntries, byKey, setup).total;
  };
  // Expand the day that matches today — mapped purely by ORDER from the show's
  // start date (day 1 = earliest configured date, day 2 = +1, …), ignoring names.
  const addDays = (iso: string, n: number) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  // saturdayDate = "Fecha de inicio" (show start); sundayDate = "Fecha de fin".
  const startDate = (boot.event.saturdayDate || boot.event.sundayDate) || undefined;
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
  const todayIdx = startDate ? config.days.findIndex((_, i) => addDays(startDate, i) === today) : -1;
  const defaultOpen = todayIdx >= 0 ? config.days[todayIdx] : config.days[0];
  return (
    <div className="space-y-3">
      {config.days.map((day) => {
        const heights = activeHeightsForDay(config, null, day);
        return (
          <details key={day} open={day === defaultOpen} className="group rounded-xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
              <span className="text-sm font-bold uppercase tracking-wide text-slate-600">
                {day}
                <span className="ml-2 text-xs font-normal normal-case text-slate-400">{heights.length} prueba(s)</span>
              </span>
              <span className="text-slate-400 transition group-open:rotate-180">▾</span>
            </summary>
            <div className="px-4 pb-4">
              {heights.length === 0 ? (
                <p className="text-sm text-slate-400">No hay pruebas programadas este día.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {heights.map((h) => {
                    const n = countFor(h, day);
                    const setup = boot.setups.find((s) => s.height === h && s.day === day);
                    const fmt = setup?.format || defaultFormatForHeight(h);
                    return (
                      <button key={h} disabled={n === 0} onClick={() => onPick(h, day)}
                        className={"rounded-lg border p-3 text-left transition " + (n === 0 ? "cursor-not-allowed border-slate-100 text-slate-300" : "border-slate-200 hover:border-blue-400 hover:shadow")}>
                        <div className="text-lg font-bold text-slate-900">{h}</div>
                        <div className="text-xs text-slate-500">{n} binomio(s)</div>
                        <div className="mt-1 text-[11px] font-semibold text-blue-600">{FORMAT_LABELS[fmt]}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

// ---- Scoring one class on one day ------------------------------------------
function ClassScoring({ slug, boot, height, day, onBack, onSetupSaved }: {
  slug: string; boot: BootstrapData; height: string; day: string; onBack: () => void; onSetupSaved: (b: BootstrapData) => void;
}) {
  const existing = boot.setups.find((s) => s.height === height && s.day === day);
  const mixed = useMemo(() => mixedSectionsFor(boot.config, height), [boot.config, height]);
  const mixedNames = useMemo(() => mixed.map((m) => m.section), [mixed]);
  const [format, setFormat] = useState<string>(existing?.format || defaultFormatForHeight(height));
  const [params, setParams] = useState<Record<string, number>>(() => {
    const f = existing?.format || defaultFormatForHeight(height);
    const base = existing?.params && Object.keys(existing.params).length ? existing.params : defaultParams(f);
    return withMixedDefaults(f, base, mixedSectionsFor(boot.config, height));
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [lastId, setLastId] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [add, setAdd] = useState({ clubId: "", rider: "", horse: "", section: "" });
  const [addRiderId, setAddRiderId] = useState<string | null>(null);
  const [addHorseId, setAddHorseId] = useState<string | null>(null);
  const [adding, setAdding] = useState<string>("");
  const [queue, setQueue] = useState("");

  const sectionOptions = useMemo(
    () => [...new Set([...(mixedNames.length ? mixedNames : boot.config.sections || []), ...(boot.config.extempSections || [])])],
    [boot.config, mixedNames]
  );
  // Rider/horse suggestions from the cached roster (works offline). Deduped by id.
  const riderOptions = useMemo(() => {
    const m = new Map<string, string>();
    boot.entries.forEach((e) => { const id = e.riderKey || e.rider; if (id && !m.has(id)) m.set(id, e.rider); });
    return [...m.entries()].map(([id, label]) => ({ id, label }));
  }, [boot.entries]);
  const horseOptions = useMemo(() => {
    const m = new Map<string, string>();
    boot.entries.forEach((e) => { const id = e.horseKey || e.horse; if (id && !m.has(id)) m.set(id, e.horse); });
    return [...m.entries()].map(([id, label]) => ({ id, label }));
  }, [boot.entries]);

  // Add a late binomio to this class. Flags it is_extemp; numbered E1, E2, … by
  // how many extemporáneos are already in the class. Same billing as any entry.
  async function addBinomio() {
    const rider = add.rider.trim();
    const horse = add.horse.trim();
    if (!add.clubId || !rider || !horse || !add.section) { setAdding("Complete club, jinete, caballo y sección."); return; }
    // Local-first: generate the id here so it works fully offline. Append to the
    // cached roster + working list immediately and queue the creation for sync.
    const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const nb = { ...boot, entries: [...boot.entries, { id, rider, horse, height, section: add.section, days: [day], isExtemp: true, riderKey: addRiderId ?? undefined, horseKey: addHorseId ?? undefined }] };
    await saveBootstrap(slug, nb);
    onSetupSaved(nb);
    await putNewEntry(slug, { entryId: id, clubId: add.clubId, riderId: addRiderId, riderName: rider, horseId: addHorseId, horseName: horse, height, day, section: add.section });
    // Position rule: END only if Training/FC section OR the class is in session;
    // otherwise FRONT, numbered 1A, 1B, … (newest furthest to the front).
    const goesEnd = (boot.config.extempSections || []).includes(add.section) || classStatus === "in_progress";
    setRows((rs) => {
      let no: string;
      if (goesEnd) no = `E${rs.filter((r) => String(r.no).startsWith("E")).length + 1}`;
      else no = `1${String.fromCharCode(65 + rs.filter((r) => /^1[A-Za-z]+$/.test(String(r.no))).length)}`;
      const club = boot.clubs.find((c) => c.id === add.clubId)?.name || "";
      const newRow = { entryId: id, no, rider, horse, section: add.section, club, ext: true, f1: "", t1: "", status1: "OK", f2: "", t2: "", status2: "OK", scored: false, committed: false };
      return goesEnd ? [...rs, newRow] : [newRow, ...rs];
    });
    setAdd({ clubId: "", rider: "", horse: "", section: "" });
    setAddRiderId(null); setAddHorseId(null);
    setAddOpen(false);
    setAdding("");
    flushQueue(slug).catch(() => {}); // opportunistic sync if online
  }

  // Change a binomio's section on the fly (re-ranks immediately; persists to the
  // entry so the public ranking + exports follow). Best-effort online.
  function setRowSection(entryId: string, section: string) {
    setRows((rs) => rs.map((r) => (r.entryId === entryId ? { ...r, section } : r)));
    const nb = { ...boot, entries: boot.entries.map((e) => (e.id === entryId ? { ...e, section } : e)) };
    saveBootstrap(slug, nb).catch(() => {});
    onSetupSaved(nb);
    fetch(`/api/events/${slug}/scoring/set-section`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entryId, section }),
    }).catch(() => {});
  }

  // ---- Live state for the public view (status + current rider) ----
  const [classStatus, setClassStatus] = useState<string>(existing?.status || "pending");
  // Can't rank/score until the class has been started.
  const scoringLocked = classStatus === "pending";
  const currentRef = useRef<string | null>(existing?.current_entry_id ?? null);
  const [currentId, setCurrentId] = useState<string | null>(existing?.current_entry_id ?? null);

  // Best-effort push to the server (only matters when online; the public view
  // reads it). Failures are ignored — scoring stays fully offline-capable.
  const pushLive = useCallback((patch: { status?: string; currentEntryId?: string | null }) => {
    fetch(`/api/events/${slug}/scoring/live-state`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ height, day, ...patch }),
    }).catch(() => {});
  }, [slug, height, day]);

  const dayCommitted = (boot.committedDays ?? []).includes(day);

  function startClass() {
    if (!dayCommitted) {
      alert(`No se puede iniciar la calificación: primero cierre las inscripciones y comprometa las listas de ${day} en “Listas”.`);
      return;
    }
    setClassStatus("in_progress");
    pushLive({ status: "in_progress" });
  }
  function endClass() { setClassStatus("finished"); pushLive({ status: "finished", currentEntryId: null }); currentRef.current = null; setCurrentId(null); }
  function resetClass() {
    if (!confirm("¿Reiniciar esta clase a “Sin iniciar”? Se desbloquearán las inscripciones de esta prueba. Los resultados ya capturados no se borran.")) return;
    setClassStatus("pending");
    pushLive({ status: "pending", currentEntryId: null });
    currentRef.current = null;
    setCurrentId(null);
  }

  // Persist the class format + time allowances to the server (best-effort, no
  // start order → never clobbers the draw). Without this the PUBLIC view can't
  // compute time penalties and shows fewer faults than the judging device.
  useEffect(() => {
    fetch(`/api/events/${slug}/scoring/setup`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ height, day, format, params }),
    }).catch(() => {});
  }, [slug, height, day, format, params]);

  // The rider currently being judged = whichever row's field is focused.
  function markCurrent(entryId: string) {
    if (currentRef.current === entryId) return;
    currentRef.current = entryId;
    setCurrentId(entryId);
    if (classStatus === "in_progress") pushLive({ currentEntryId: entryId });
  }

  const hasR2 = formatHasSecondRound(format);
  const hasStatus2 = formatHasSecondStatus(format);
  const hasSession = formatHasSession(format);

  // Build the working rows from the saved start order (or a fresh draw) merged
  // with any stored results.
  useEffect(() => {
    (async () => {
      const stored = await loadResults(slug);
      const belongs = (e: typeof boot.entries[number]) =>
        e.height === height && (Array.isArray(e.days) ? e.days : []).includes(day);
      const order = existing?.start_order && existing.start_order.length
        ? (() => {
            const inOrder = new Set(existing.start_order.map((o) => o.entry_id));
            const drawn = existing.start_order
              // Skip entries no longer in the roster (deleted from sign-ups) so a
              // ghost row never appears — and its stray result can't block sync.
              .filter((o) => boot.entries.some((x) => x.id === o.entry_id))
              .map((o) => {
                const e = boot.entries.find((x) => x.id === o.entry_id);
                return { entryId: o.entry_id, no: o.no, rider: e?.rider || "", horse: e?.horse || "", section: e?.section || "", lateCancel: o.lateCancel };
              });
            // Any binomio that belongs to this class but isn't in the draw yet
            // (last-minute additions / extemporáneos) goes at the FRONT, so it is
            // never hidden and is judged first.
            const extra = boot.entries
              .filter((e) => !inOrder.has(e.id) && belongs(e))
              .map((e) => ({ entryId: e.id, no: "" as number | string, rider: e.rider || "", horse: e.horse || "", section: e.section || "" }));
            return [...extra, ...drawn];
          })()
        : buildStartList(boot.entries, height, day, 1, mixedSectionsFor(boot.config, height).map((m) => m.section));
      setRows(order.map((o) => {
        const r = stored[`${o.entryId}|${height}|${day}`];
        const be = boot.entries.find((x) => x.id === o.entryId);
        const ext = !!be?.isExtemp;
        // A cancelled binomio counts as NP and is treated as already scored, so
        // it drops off the pending-to-score list (it shows crossed out below).
        const club = be?.club || "";
        const lateCancel = (o as { lateCancel?: boolean }).lateCancel;
        if (be?.cancelled) {
          return {
            entryId: o.entryId, no: o.no, rider: o.rider, horse: o.horse, section: o.section, club, ext, cancelled: true, lateCancel,
            f1: "", t1: "", status1: "NP", f2: "", t2: "", status2: "NP",
            scored: true, committed: true,
          };
        }
        const committed = !!r && (format === "participation" || r.r1Faults !== "" || r.r1Time != null || r.r1Status !== "OK");
        return {
          entryId: o.entryId, no: o.no, rider: o.rider, horse: o.horse, section: o.section, club, ext,
          f1: r?.r1Faults ?? "", t1: r?.r1Time != null ? String(r.r1Time) : "", status1: r?.r1Status ?? "OK",
          f2: r?.r2Faults ?? "", t2: r?.r2Time != null ? String(r.r2Time) : "", status2: r?.r2Status ?? "OK",
          scored: committed, committed,
        };
      }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, height, day]);

  const fmtObj = useMemo(() => classFormatFromSetup(format, params, mixedNames), [format, params, mixedNames]);

  // Flag Abierta binomios whose HORSE already ran the Libre section in an earlier
  // class that day (by the configured run order). Horse-only match.
  const librePriorEntryIds = useMemo(() => {
    const run = dayHeightOrder(boot.config, null, day);
    const idx = run.indexOf(height);
    const earlier = new Set(run.slice(0, idx < 0 ? 0 : idx));
    const libreHorses = new Set<string>();
    for (const e of boot.entries) {
      if (e.cancelled) continue;
      if ((e.section || "").trim().toLowerCase() !== "libre") continue;
      if (!(Array.isArray(e.days) ? e.days : []).includes(day)) continue;
      if (!earlier.has(e.height)) continue;
      libreHorses.add(e.horseKey || e.horse);
    }
    const flagged = new Set<string>();
    if (libreHorses.size === 0) return flagged;
    for (const e of boot.entries) {
      if (e.height !== height || !(Array.isArray(e.days) ? e.days : []).includes(day)) continue;
      if ((e.section || "").trim().toLowerCase() !== "abierta") continue;
      if (libreHorses.has(e.horseKey || e.horse)) flagged.add(e.id);
    }
    return flagged;
  }, [boot.entries, boot.config, height, day]);

  // Ranking over every scored/committed binomio in this class.
  const { byId, points } = useMemo(() => {
    const inputs: ScoreInput[] = rows.filter((r) => r.scored || r.committed).map((r) => ({
      id: r.entryId, section: r.section || "—",
      r1: { faults: parseFaultShorthand(r.f1), timeSec: r.status1 === "NP" ? null : num(r.t1), fell: hasFallMarker(r.f1), status: r.status1 as Status },
      r2: hasR2 ? { faults: parseFaultShorthand(r.f2), timeSec: num(r.t2), fell: hasFallMarker(r.f2), status: (hasStatus2 ? r.status2 : "OK") as Status } : null,
    }));
    const scored = scoreClass(fmtObj, inputs);
    const pts = classPoints(fmtObj, scored);
    return { byId: Object.fromEntries(scored.map((s) => [s.id, s])) as Record<string, ScoredRow>, points: Object.fromEntries([...pts.entries()]) };
  }, [rows, fmtObj, hasR2, hasStatus2]);

  const patch = (entryId: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.entryId === entryId ? { ...r, ...p } : r)));

  const persist = useCallback((r: Row) => {
    const row: ResultRow = {
      entryId: r.entryId, height, day,
      r1Faults: r.f1, r1Time: num(r.t1), r1Status: r.status1,
      r2Faults: r.f2, r2Time: num(r.t2), r2Status: hasStatus2 ? r.status2 : "OK",
      clientUpdatedAt: new Date().toISOString(),
    };
    putResult(slug, row);
  }, [slug, height, day, hasStatus2]);

  // Enter in a scoring field = commit + persist + re-rank.
  const onEnter = (entryId: string) => {
    const r = rows.find((x) => x.entryId === entryId);
    if (!r) return;
    patch(entryId, { scored: true, committed: true });
    persist({ ...r, scored: true, committed: true });
    setLastId(entryId);
  };

  const rowsRef = useRef<Row[]>(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const consecutivePhases = format === "two_phase" || format === "two_phase_special";

  const timerSlot = (r: Row): 1 | 2 | null => {
    if (r.cancelled || r.committed || r.status1 !== "OK") return null;
    if (r.t1.trim() === "") return 1;
    if (hasR2 && r.t2.trim() === "" && (consecutivePhases || r.scored)) return 2;
    return null;
  };

  const slotTag = (slot: 1 | 2) => (slot === 1 ? (consecutivePhases ? "F1" : "R1") : (consecutivePhases ? "F2" : "R2"));

  const onTimerTime = (seconds: number): string => {
    if (scoringLocked) return "· clase sin iniciar, no asignado";
    const r = rowsRef.current.find((x) => x.entryId === currentRef.current && !x.committed && !x.cancelled);
    if (!r) return "· seleccione un binomio, no asignado";
    const slot = timerSlot(r);
    if (!slot) return `· #${r.no} ya tiene tiempo, no asignado`;
    const t = seconds.toFixed(2);
    setRows((list) => list.map((x) => (x.entryId === r.entryId ? (slot === 1 ? { ...x, t1: t } : { ...x, t2: t }) : x)));
    return `→ #${r.no} ${slotTag(slot)}`;
  };

  const timerNext = (() => {
    const r = rows.find((x) => x.entryId === currentId && !x.committed && !x.cancelled);
    if (!r) return null;
    const slot = timerSlot(r);
    return { label: `#${r.no} ${r.rider} / ${r.horse} · ${slot ? slotTag(slot) : "ya tiene tiempo"}` };
  })();

  // Save the class setup (format + params + current order) to server + cache.
  async function saveSetup() {
    const startOrder = rows.map((r) => ({ entry_id: r.entryId, no: r.no }));
    setSavedMsg("Guardando…");
    try {
      const res = await fetch(`/api/events/${slug}/scoring/setup`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ height, day, format, params, startOrder }),
      });
      if (!res.ok) throw new Error();
      const setups = boot.setups.filter((s) => !(s.height === height && s.day === day));
      setups.push({ height, day, format, params, start_order: startOrder });
      const nb = { ...boot, setups };
      await saveBootstrap(slug, nb);
      onSetupSaved(nb);
      setSavedMsg("Configuración guardada ✓");
    } catch {
      setSavedMsg("Guardado local (se sincroniza al reconectar)");
    }
    setTimeout(() => setSavedMsg(""), 2500);
  }

  // Persist the current order + numbers (labels kept exactly) to the class setup.
  function saveOrder(ordered: Row[]) {
    const startOrder = ordered.map((r) => ({ entry_id: r.entryId, no: r.no }));
    fetch(`/api/events/${slug}/scoring/setup`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ height, day, format, params, startOrder }),
    }).then(async (res) => {
      if (!res.ok) return;
      const setups = boot.setups.filter((s) => !(s.height === height && s.day === day));
      setups.push({ height, day, format, params, start_order: startOrder });
      const nb = { ...boot, setups };
      await saveBootstrap(slug, nb);
      onSetupSaved(nb);
    }).catch(() => {});
  }

  // The ONLY way to reorder: type the start numbers (e.g. "5,7,6A,1") and bring
  // them to the top of the list, in that order. Consumes the first each click.
  function applyQueue() {
    const seq = queue.split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (seq.length === 0) return;
    setRows((rs) => {
      const orig = new Map(rs.map((r, i) => [r.entryId, i]));
      const key = (r: Row) => seq.indexOf(String(r.no).trim().toUpperCase());
      const next = [...rs].sort((a, b) => {
        const ai = key(a), bi = key(b);
        const ap = ai < 0 ? 1000 + (orig.get(a.entryId) ?? 0) : ai;
        const bp = bi < 0 ? 1000 + (orig.get(b.entryId) ?? 0) : bi;
        return ap - bp;
      });
      saveOrder(next);
      return next;
    });
    setQueue((q) => q.replace(/^\s*[^,]*,?\s*/, ""));
  }

  // Sort the list by start number, lowest to highest (does NOT re-draw / renumber).
  // Labels like "1A"/"1B" are front-inserted extemps that run BEFORE their number,
  // newest first — so within a number: lettered entries (reverse-alpha) then the
  // plain number. Result e.g.: 1B, 1A, 1, 2, 3A, 3, 4.
  function sortByNumber() {
    const parse = (no: number | string) => {
      const str = String(no ?? "").trim().toUpperCase();
      const m = str.match(/^(\d+)([A-Z]*)$/);
      if (m) return { n: parseInt(m[1], 10), suf: m[2] };
      const n = Number(str);
      return { n: Number.isFinite(n) ? n : Infinity, suf: str };
    };
    setRows((rs) => {
      const next = [...rs].sort((a, b) => {
        const pa = parse(a.no), pb = parse(b.no);
        if (pa.n !== pb.n) return pa.n - pb.n;
        if (pa.suf === pb.suf) return 0;
        if (pa.suf === "") return 1; // plain number comes after its lettered extemps
        if (pb.suf === "") return -1;
        return pb.suf.localeCompare(pa.suf); // letters reverse-alpha: 1B before 1A
      });
      saveOrder(next);
      return next;
    });
  }

  function startSession() {
    let n = 0;
    setRows((rs) => rs.map((r) => { const s = byId[r.entryId]; if (r.committed && s && s.advanced) { n++; return { ...r, committed: false }; } return r; }));
    if (n === 0) alert("Aún no hay binomios clasificados.");
  }

  const last = lastId ? rows.find((r) => r.entryId === lastId) : null;
  const lastScore = last ? byId[last.entryId] : null;
  // Effective status: for two-phase special a phase-2 elimination (round-1 OK)
  // is shown/grouped by the phase-2 status.
  const effStatus = (r: Row) =>
    r.status1 !== "OK" ? r.status1 : format === "two_phase_special" && r.status2 !== "OK" ? r.status2 : "OK";
  // Within a section: ranked placings first, then unplaced grouped FC, T, RT, EL, NP.
  const grp = (r: Row) => {
    if (byId[r.entryId]?.rankSection != null) return 0;
    return (({ FC: 1, T: 2, RT: 3, EL: 4, NP: 5 }) as Record<string, number>)[effStatus(r)] ?? 6;
  };
  const committed = rows.filter((r) => r.committed).sort((a, b) =>
    (mixed.length ? 0 : (a.section || "").localeCompare(b.section || "")) || grp(a) - grp(b) ||
    ((byId[a.entryId]?.rankSection ?? 1e9) - (byId[b.entryId]?.rankSection ?? 1e9)));
  const pendingRows = rows.filter((r) => !r.committed);

  // ---- Per-format result data (mirrors the public results view) ------------
  const threeColJ = format === "two_phase_special" || format === "optimum_two_round";
  const twoColJ = format === "table_a_jo" || format === "two_phase";
  const idealColJ = format === "optimum_window";
  const taN = (k: string) => Number(params[k]) || 0;
  const taFor = (section: string) => {
    const pp = mixedNames.includes(section) ? paramsForSection(params, section) : params;
    const n = (k: string) => Number(pp[k]) || 0;
    return { ta1v: format === "table_a_jo" ? n("taSec") : n("ta1Sec"), ta2v: format === "table_a_jo" ? n("joTaSec") : n("ta2Sec") };
  };
  const noTimePenF = format === "optimum_two_round" || format === "optimum_window";
  const timeOverF = (t: number | null, ta: number) => (t != null && ta > 0 && t > ta ? Math.ceil(t - ta) : 0);
  const effTime = (tStr: string, fStr: string) => { const x = num(tStr); return x == null ? null : hasFallMarker(fStr) ? x + 6 : x; };

  // Raw per-round figures + per-format aggregates for one row.
  function parts(r: Row) {
    const s = byId[r.entryId];
    const jf1 = parseFaultShorthand(r.f1);
    const jf2 = parseFaultShorthand(r.f2);
    const t1 = effTime(r.t1, r.f1);
    const t2 = effTime(r.t2, r.f2);
    const r2done = hasR2 && t2 != null;
    const { ta1v, ta2v } = taFor(r.section);
    const tp1 = noTimePenF ? 0 : timeOverF(t1, ta1v);
    const tp2 = r2done && !noTimePenF ? timeOverF(t2, ta2v) : 0;
    const diff =
      format === "optimum_window" ? (s?.tieTime ?? null)
      : format === "optimum_two_round" && r2done && t1 != null && t2 != null ? Math.abs(t2 - t1)
      : null;
    return { s, jf1, jf2, t1, t2, r2done, tp1, tp2, sJump: s?.jumpPens ?? null, sTimePen: s?.timePens ?? null, diff };
  }

  // Number of result columns for the current format.
  const resultCols = threeColJ ? 3 : twoColJ ? 2 : idealColJ ? 2 : 1;

  // Live accumulated faults while a binomio is being scored (before commit).
  function liveFaults(r: Row): number | null {
    if (r.f1 === "" && r.t1 === "" && r.f2 === "" && r.t2 === "") return null;
    const p = parts(r);
    if (!hasR2) {
      if (format === "optimum_window") {
        let tp = 0;
        const lower = taN("lowerSec"), upper = taN("upperSec");
        if (p.t1 != null) { if (lower && p.t1 < lower) tp = Math.ceil(lower - p.t1); else if (upper && p.t1 > upper) tp = Math.ceil(p.t1 - upper); }
        return p.jf1 + tp;
      }
      if (format === "participation" || format === "time_only" || format === "table_c") return p.jf1;
      return p.jf1 + p.tp1;
    }
    const p1 = p.jf1 + p.tp1;
    const has2 = r.f2 !== "" || r.t2 !== "";
    const p2v = has2 ? p.jf2 + p.tp2 : 0;
    return p1 + p2v;
  }

  // Render the result cell(s) for one row, by format (judge sees everything).
  function resultCells(r: Row) {
    // Non-finishers (EL/RT/NP/FC/T, and cancelled=NP) show their status code.
    if (effStatus(r) !== "OK") {
      return <td colSpan={resultCols} className="p-2 text-center font-bold text-rose-600">{effStatus(r)}</td>;
    }
    const p = parts(r);
    if (threeColJ) {
      return (<>
        <td className="p-2 text-center text-slate-700">{rCell(p.jf1, p.tp1, p.t1)}</td>
        <td className="p-2 text-center text-slate-700">{p.r2done ? rCell(p.jf2, p.tp2, p.t2) : "—"}</td>
        <td className="p-2 text-center font-bold text-slate-900">
          {format === "optimum_two_round" ? (p.r2done ? rDiffCell(p.jf2, p.diff) : p.jf1) : rCell(p.sJump, p.sTimePen, p.r2done ? p.t2 : p.t1)}
        </td>
      </>);
    }
    if (twoColJ) {
      return (<>
        <td className="p-2 text-center text-slate-700">{rCell(p.jf1, p.tp1, p.t1)}</td>
        <td className="p-2 text-center text-slate-700">{p.r2done ? rCell(p.jf2, p.tp2, p.t2) : "—"}</td>
      </>);
    }
    if (idealColJ) {
      return (<>
        <td className="p-2 text-center font-bold text-slate-900">{rCell(p.sJump, p.sTimePen, p.t1)}</td>
        <td className="p-2 text-center text-slate-700">{rDiffCell((p.sJump ?? 0) + (p.sTimePen ?? 0), p.diff)}</td>
      </>);
    }
    return <td className="p-2 text-center font-bold text-slate-900">{rCell(p.sJump, p.sTimePen, p.t1)}</td>;
  }
  const resultHeaders = threeColJ
    ? <><th className="p-2">R1</th><th className="p-2">R2</th><th className="p-2">Final</th></>
    : twoColJ
      ? <><th className="p-2">R1</th><th className="p-2">R2</th></>
      : idealColJ
        ? <><th className="p-2">R</th><th className="p-2">Dif.</th></>
        : <th className="p-2">R</th>;

  return (
    <div className="mt-3 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onBack} className="text-sm font-semibold text-slate-500">← Categorías</button>
        <h2 className="text-xl font-bold text-slate-900">{height} · {day}</h2>
        <select value={format} onChange={(e) => { setFormat(e.target.value); setParams(withMixedDefaults(e.target.value, defaultParams(e.target.value), mixed)); }} className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
          {FORMAT_KINDS.map((k) => <option key={k} value={k}>{FORMAT_LABELS[k]}</option>)}
        </select>
        <input value={queue} onChange={(e) => setQueue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyQueue(); } }} placeholder="Orden: 5,7,9…" inputMode="text" className="w-32 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        <button onClick={applyQueue} className="rounded-md bg-indigo-600 px-3 py-1 text-sm font-semibold text-white">Subir al inicio</button>
        <button onClick={sortByNumber} className="rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700">Ordenar por número</button>
        {hasSession && <button onClick={startSession} className="rounded-md bg-blue-600 px-3 py-1 text-sm font-semibold text-white">Iniciar 2da ronda</button>}
        <button onClick={saveSetup} className="rounded-md bg-slate-800 px-3 py-1 text-sm font-semibold text-white">Guardar configuración</button>
        <button onClick={() => setAddOpen((v) => !v)} className="rounded-md bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">+ Agregar binomio</button>
        {classStatus !== "in_progress" ? (
          <button onClick={startClass} className="rounded-md bg-emerald-600 px-3 py-1 text-sm font-semibold text-white">▶ Iniciar clase</button>
        ) : (
          <button onClick={endClass} className="rounded-md bg-rose-600 px-3 py-1 text-sm font-semibold text-white">■ Finalizar clase</button>
        )}
        {classStatus !== "pending" && (
          <button onClick={resetClass} className="rounded-md border border-slate-400 bg-white px-3 py-1 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">↺ Reiniciar</button>
        )}
        <span className={"rounded-full px-2.5 py-0.5 text-xs font-bold " + (classStatus === "in_progress" ? "bg-emerald-100 text-emerald-800" : classStatus === "finished" ? "bg-slate-200 text-slate-700" : "bg-amber-100 text-amber-800")}>
          {classStatus === "in_progress" ? "EN PROGRESO (público)" : classStatus === "finished" ? "Finalizada" : "Sin iniciar"}
        </span>
        {savedMsg && <span className="text-xs font-semibold text-emerald-700">{savedMsg}</span>}
      </div>

      {addOpen && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <span className="basis-full text-[11px] font-bold uppercase tracking-wide text-amber-700">Agregar extemporáneo a {height} · {day}</span>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600"><span>Club</span>
            <select value={add.clubId} onChange={(e) => setAdd({ ...add, clubId: e.target.value })} className="rounded border border-slate-300 px-2 py-1">
              <option value="">Seleccione…</option>
              {boot.clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600" style={{ minWidth: 190 }}><span>Participante</span>
            <Combobox placeholder="Buscar o crear…" query={add.rider} items={riderOptions}
              onQueryChange={(t) => { setAdd((a) => ({ ...a, rider: t })); setAddRiderId(null); }}
              onSelectExisting={(id, l) => { setAdd((a) => ({ ...a, rider: l })); setAddRiderId(id); }}
              onCreateNew={(t) => { setAdd((a) => ({ ...a, rider: t })); setAddRiderId(null); }}
              createLabel={(t) => `Crear jinete: “${t}”`} /></label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600" style={{ minWidth: 190 }}><span>Caballo</span>
            <Combobox placeholder="Buscar o crear…" query={add.horse} items={horseOptions}
              onQueryChange={(t) => { setAdd((a) => ({ ...a, horse: t })); setAddHorseId(null); }}
              onSelectExisting={(id, l) => { setAdd((a) => ({ ...a, horse: l })); setAddHorseId(id); }}
              onCreateNew={(t) => { setAdd((a) => ({ ...a, horse: t })); setAddHorseId(null); }}
              createLabel={(t) => `Crear caballo: “${t}”`} /></label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600"><span>Sección</span>
            <select value={add.section} onChange={(e) => setAdd({ ...add, section: e.target.value })} className="rounded border border-slate-300 px-2 py-1">
              <option value="">Seleccione…</option>
              {sectionOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <button onClick={addBinomio} className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white">Agregar</button>
          {adding && <span className="text-xs font-semibold text-amber-800">{adding}</span>}
        </div>
      )}

      <ParamPanel format={format} params={params} setParams={setParams} mixed={mixed} />

      <FarmtekPanel target={timerNext} onTime={onTimerTime} />

      {lastScore && last && (() => {
        const p = parts(last);
        const resumen = effStatus(last) !== "OK" ? effStatus(last) : threeColJ
          ? `R1 ${rCell(p.jf1, p.tp1, p.t1)} · R2 ${p.r2done ? rCell(p.jf2, p.tp2, p.t2) : "—"} · Final ${format === "optimum_two_round" ? (p.r2done ? rDiffCell(p.jf2, p.diff) : p.jf1) : rCell(p.sJump, p.sTimePen, p.r2done ? p.t2 : p.t1)}`
          : twoColJ
            ? `R1 ${rCell(p.jf1, p.tp1, p.t1)} · R2 ${p.r2done ? rCell(p.jf2, p.tp2, p.t2) : "—"}`
            : idealColJ
              ? `R ${rCell(p.sJump, p.sTimePen, p.t1)} · Dif ${rDiffCell((p.sJump ?? 0) + (p.sTimePen ?? 0), p.diff)}`
              : `R ${rCell(p.sJump, p.sTimePen, p.t1)}`;
        return (
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-slate-200">
            <span>Último: <b className="text-white uppercase">#{last.no} {last.rider} / {last.horse}{last.club ? ` · ${last.club}` : ""}</b></span>
            <span>Lugar <b className="text-white">{lastScore.rankSection ?? "—"}º</b></span>
            <span>Obst. <b className="text-white">{p2(lastScore.jumpPens)}</b></span>
            <span>Pen. tiempo <b className="text-white">{p2(lastScore.timePens)}</b></span>
            <span>Total <b className="text-white">{p2(lastScore.totalPens)}</b></span>
            <span className="text-slate-300">{resumen}</span>
            <span>Puntos <b className="text-white">{p2(points[last.entryId])}</b></span>
            <span>Estado <b className="text-white">{last.status1}</b></span>
          </div>
        );
      })()}

      {classStatus === "in_progress" && rows.some((r) => r.lateCancel && r.cancelled) && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200">
          <span className="font-bold">⚠ Cancelación con la clase en curso:</span>{" "}
          {rows.filter((r) => r.lateCancel && r.cancelled).map((r) => `${r.rider} · ${r.horse}`).join("; ")}.
          <span className="ml-1 font-medium">Verifique que no esté en pista.</span>
        </div>
      )}

      {scoringLocked && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
          <span>Inicie la clase para comenzar a calificar. Puede ajustar el orden y la configuración antes de iniciar.</span>
          <button onClick={startClass} className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-bold text-white">▶ Iniciar clase</button>
        </div>
      )}

      <div className={"overflow-x-auto rounded-xl border border-slate-200 bg-white " + (scoringLocked ? "opacity-60" : "")}>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <th className="p-2">No.</th><th className="p-2">Lugar</th><th className="p-2 text-left">Binomio</th>
            <th className="p-2">Faltas</th><th className="p-2">Tiempo</th><th className="p-2">Estado</th>
            {hasR2 && <><th className="p-2">Faltas 2</th><th className="p-2">Tiempo 2</th></>}{hasStatus2 && <th className="p-2">Estado 2</th>}
            <th className="p-2">Faltas (vivo)</th>
          </tr></thead>
          <tbody>
            {pendingRows.map((r) => {
              const s = r.scored ? byId[r.entryId] : null;
              return (
                <tr key={r.entryId} onFocus={() => markCurrent(r.entryId)} onClick={() => markCurrent(r.entryId)} className={"cursor-pointer border-b border-slate-200 " + (currentId === r.entryId && classStatus === "in_progress" ? "ring-2 ring-emerald-400 " : "") + (r.scored ? "bg-blue-50" : "")}>
                  <td className="p-2 text-center">
                    <input value={String(r.no ?? "")} onChange={(e) => patch(r.entryId, { no: e.target.value })} onBlur={() => setRows((rs) => { saveOrder(rs); return rs; })} className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-bold" />
                  </td>
                  <td className="p-2 text-center font-bold text-blue-700">{s?.rankSection != null ? s.rankSection + "º" : ""}</td>
                  <td className="p-2 text-left">
                    <div className="font-semibold uppercase text-slate-900">{r.rider}{r.ext && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">EXT</span>}{librePriorEntryIds.has(r.entryId) && <span title="Este caballo ya corrió en Libre en una prueba anterior del día" className="ml-1.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700">LIBRE PREVIO</span>}</div>
                    <div className="flex items-center gap-1 text-xs uppercase text-slate-500">
                      <span>{r.horse}{r.club ? ` · ${r.club}` : ""} ·</span>
                      <select value={r.section} onChange={(e) => setRowSection(r.entryId, e.target.value)} onFocus={() => markCurrent(r.entryId)} className="rounded border border-slate-300 px-1 py-0.5 text-[11px] uppercase">
                        {[...new Set([r.section, ...sectionOptions])].filter(Boolean).map((sec) => <option key={sec} value={sec}>{sec}</option>)}
                      </select>
                    </div>
                  </td>
                  <td className="p-2"><input disabled={scoringLocked} value={r.f1} onChange={(e) => patch(r.entryId, { f1: e.target.value })} onKeyDown={(e) => e.key === "Enter" && onEnter(r.entryId)} className="w-40 rounded border border-slate-300 px-2 py-1 disabled:bg-slate-100 disabled:text-slate-400" placeholder="obst. · RM" /></td>
                  <td className="p-2"><input disabled={scoringLocked} type="number" step="0.01" value={r.t1} onChange={(e) => patch(r.entryId, { t1: e.target.value })} onKeyDown={(e) => e.key === "Enter" && onEnter(r.entryId)} className="w-20 rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-100 disabled:text-slate-400" /></td>
                  <td className="p-2"><select disabled={scoringLocked} value={r.status1} onChange={(e) => patch(r.entryId, { status1: e.target.value })} className="rounded border border-slate-300 px-1 py-1 disabled:bg-slate-100 disabled:text-slate-400">{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></td>
                  {hasR2 && <><td className="p-2"><input disabled={scoringLocked} value={r.f2} onChange={(e) => patch(r.entryId, { f2: e.target.value })} onKeyDown={(e) => e.key === "Enter" && onEnter(r.entryId)} className="w-28 rounded border border-slate-300 px-2 py-1 disabled:bg-slate-100 disabled:text-slate-400" /></td>
                  <td className="p-2"><input disabled={scoringLocked} type="number" step="0.01" value={r.t2} onChange={(e) => patch(r.entryId, { t2: e.target.value })} onKeyDown={(e) => e.key === "Enter" && onEnter(r.entryId)} className="w-20 rounded border border-slate-300 px-2 py-1 text-right disabled:bg-slate-100 disabled:text-slate-400" /></td></>}
                  {hasStatus2 && <td className="p-2"><select disabled={scoringLocked} value={r.status2} onChange={(e) => patch(r.entryId, { status2: e.target.value })} className="rounded border border-slate-300 px-1 py-1 disabled:bg-slate-100 disabled:text-slate-400">{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></td>}
                  <td className="p-2 text-center"><span className="inline-block min-w-7 rounded bg-slate-900 px-2 py-0.5 font-bold text-white">{(() => { const lf = liveFaults(r); return lf == null ? "—" : lf; })()}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-500">Resultados</h3>
        {committed.length === 0 ? <p className="text-sm text-slate-500">Aún no hay resultados.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th className="p-2">Lugar</th><th className="p-2">No.</th><th className="p-2 text-left">Binomio</th>
                {resultHeaders}
                <th className="p-2">Est.</th><th className="p-2"></th>
              </tr></thead>
              <tbody>
                {committed.map((r) => {
                  const s = byId[r.entryId] || ({} as ScoredRow);
                  return (
                    <tr key={r.entryId} className={"border-b border-slate-200 " + (r.cancelled ? "text-slate-400 line-through " : s.rankSection === 1 ? "bg-emerald-50" : s.rankSection == null ? "text-slate-400" : "")}>
                      <td className="p-2 text-center font-extrabold">{s.rankSection ?? "—"}</td>
                      <td className="p-2 text-center">{r.no}</td>
                      <td className="p-2 text-left">
                        <div className="font-semibold uppercase">{r.rider}{r.ext && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 no-underline">EXT</span>}{r.cancelled && <span className="ml-1.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 no-underline">CANCELADA</span>}</div>
                        <div className="text-xs uppercase text-slate-500">{r.horse}{r.club ? ` · ${r.club}` : ""} · {r.section}</div>
                      </td>
                      {resultCells(r)}
                      <td className="p-2 text-center">{effStatus(r)}</td>
                      <td className="p-2 text-center">{r.cancelled ? null : <button onClick={() => patch(r.entryId, { committed: false })} className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Editar</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ---- Params (distance/cadence -> editable TA + 2× limit) -------------------
function ParamPanel({ format, params, setParams, mixed }: { format: string; params: Record<string, number>; setParams: (p: Record<string, number>) => void; mixed: MixedSection[] }) {
  const set = (k: string, v: number) => setParams({ ...params, [k]: v });
  const mixedTaBlock = (key: string, label: string) => (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-slate-300 bg-white p-3">
      <span className="basis-full text-[11px] font-bold uppercase tracking-wide text-slate-500">{label} · prueba mixta</span>
      <Field label="Distancia (m)" value={params[`${key}_d`] ?? 0} onChange={(v) => setParams(recalcMixed({ ...params, [`${key}_d`]: v }, key, mixed))} />
      {mixed.map((m, i) => {
        const ta = params[`${key}@${m.section}`] ?? 0;
        return (
          <Fragment key={m.section}>
            <Field label={`Cadencia ${m.section}`} value={params[`${key}_c@${m.section}`] ?? m.speed} onChange={(v) => setParams(recalcMixed({ ...params, [`${key}_c@${m.section}`]: v }, key, mixed))} />
            <Field label={`T. permitido ${m.section}`} value={ta} hl onChange={(v) => setParams({ ...params, [`${key}@${m.section}`]: v, ...(i === 0 ? { [key]: v } : {}) })} />
            <Field label={`T. límite ${m.section}`} value={ta * 2} readOnly />
          </Fragment>
        );
      })}
    </div>
  );
  const taBlock = (key: string, label: string) => {
    if (mixed.length >= 2) return mixedTaBlock(key, label);
    const ta = params[key] ?? 0;
    return (
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-slate-300 bg-white p-3">
        <span className="basis-full text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
        <Field label="Distancia (m)" value={params[`${key}_d`] ?? 0} onChange={(v) => setParams({ ...params, [`${key}_d`]: v, [key]: ceilTA(v, params[`${key}_c`] ?? 0) })} />
        <Field label="Cadencia" value={params[`${key}_c`] ?? 0} onChange={(v) => setParams({ ...params, [`${key}_c`]: v, [key]: ceilTA(params[`${key}_d`] ?? 0, v) })} />
        <Field label="T. permitido (s)" value={ta} hl onChange={(v) => set(key, v)} />
        <Field label="T. límite (2×)" value={ta * 2} readOnly />
      </div>
    );
  };
  return (
    <div className="flex flex-wrap gap-3">
      {(format === "table_a") && taBlock("taSec", "Tiempo permitido")}
      {format === "table_a_jo" && (<>{taBlock("taSec", "TA 1ra ronda")}{taBlock("joTaSec", "TA desempate")}</>)}
      {(format === "two_phase" || format === "two_phase_special") && (<>{taBlock("ta1Sec", "TA Fase 1")}{taBlock("ta2Sec", "TA Fase 2")}</>)}
      {format === "optimum_window" && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-slate-300 bg-white p-3">
          <span className="basis-full text-[11px] font-bold uppercase tracking-wide text-slate-500">Optimum (límites)</span>
          <Field label="Distancia (m)" value={params.opt_d ?? 0} onChange={(v) => recalcOpt(params, setParams, { opt_d: v })} />
          <Field label="Cadencia óptima" value={params.opt_c ?? 0} onChange={(v) => recalcOpt(params, setParams, { opt_c: v })} />
          <Field label="± m/min" value={params.opt_o ?? 0} onChange={(v) => recalcOpt(params, setParams, { opt_o: v })} />
          <Field label="Lím. rápido (s)" value={params.lowerSec ?? 0} hl onChange={(v) => set("lowerSec", v)} />
          <Field label="Óptimo (s)" value={params.optimumSec ?? 0} hl onChange={(v) => set("optimumSec", v)} />
          <Field label="Lím. lento (s)" value={params.upperSec ?? 0} hl onChange={(v) => set("upperSec", v)} />
          <Field label="T. límite (2×)" value={(params.optimumSec ?? 0) * 2} readOnly />
        </div>
      )}
      {format === "table_c" && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-slate-300 bg-white p-3">
          <span className="basis-full text-[11px] font-bold uppercase tracking-wide text-slate-500">Table C</span>
          <Field label="Distancia (m)" value={params.tc_d ?? 0} onChange={(v) => set("tc_d", v)} />
          <Field label="T. límite (s)" value={(params.tc_d ?? 0) >= 600 ? 180 : 120} readOnly />
          <Field label="Segundos / derribo" value={params.faultSeconds ?? 4} onChange={(v) => set("faultSeconds", v)} />
        </div>
      )}
    </div>
  );
}
function recalcOpt(params: Record<string, number>, setParams: (p: Record<string, number>) => void, change: Record<string, number>) {
  const next = { ...params, ...change };
  const d = next.opt_d ?? 0, c = next.opt_c ?? 0, o = next.opt_o ?? 0;
  next.lowerSec = ceilTA(d, c + o); next.optimumSec = ceilTA(d, c); next.upperSec = ceilTA(d, c - o);
  setParams(next);
}
function Field({ label, value, onChange, hl, readOnly }: { label: string; value: number; onChange?: (v: number) => void; hl?: boolean; readOnly?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-600">
      <span>{label}</span>
      <input type="number" step="any" value={value} readOnly={readOnly} onChange={(e) => onChange?.(Number(e.target.value))}
        className={"w-28 rounded border px-2 py-1 " + (readOnly ? "border-dotted bg-slate-100 font-bold" : hl ? "border-blue-500 bg-blue-50 font-bold" : "border-slate-300")} />
    </label>
  );
}
