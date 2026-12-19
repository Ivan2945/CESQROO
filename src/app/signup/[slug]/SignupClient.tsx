"use client";
import { byName, riderName } from "@/lib/names";
import { eventPath } from "@/lib/events/slug";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { normalizeConfig, selectableSectionsUnion, daysOfferingSection } from "@/lib/events/config";
import type { ClubOption, EventRow, RosterRider, RosterHorse, EntryInput } from "@/lib/types/events";
import { CogginsNotice } from "./CogginsNotice";
import { Combobox } from "./Combobox";
import { CountPills } from "@/app/_components/CountPills";
import { summarizeCounts } from "@/lib/events/uniqueCounts";

const OTHER = "__other__";

type EntryState = {
  // Rider: either an existing rider (riderId) or a new one (riderNew + names)
  riderId: string | null;
  riderQuery: string; // text shown in the rider box
  riderNew: boolean;
  newRiderFirst: string;
  newRiderLast: string;
  // Horse: either an existing horse (horseId) or a new one (horseNew + name)
  horseId: string | null;
  horseQuery: string;
  horseNew: boolean;
  newHorseName: string;
  height: string;
  section: string;
  days: string[];
  circuit: boolean;
  discount: boolean;
  nomination: boolean;
};

const emptyEntry = (): EntryState => ({
  riderId: null,
  riderQuery: "",
  riderNew: false,
  newRiderFirst: "",
  newRiderLast: "",
  horseId: null,
  horseQuery: "",
  horseNew: false,
  newHorseName: "",
  height: "",
  section: "",
  days: [],
  circuit: false,
  discount: false,
  nomination: false,
});

const card = "rounded-xl border border-slate-200 bg-white p-6 shadow-sm";
const label = "block text-sm font-semibold text-slate-700 mb-1.5";
const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100";
const req = <span className="text-red-600">*</span>;

export default function SignupClient({ slug, extemp = false }: { slug: string; extemp?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [event, setEvent] = useState<EventRow | null>(null);
  const [clubs, setClubs] = useState<ClubOption[]>([]);

  const [clubId, setClubId] = useState("");
  const [newClubName, setNewClubName] = useState("");
  const [contact, setContact] = useState({ representative: "", coach: "", phone: "", email: "" });

  const [riders, setRiders] = useState<RosterRider[]>([]);
  const [horses, setHorses] = useState<RosterHorse[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);

  const [entries, setEntries] = useState<EntryState[]>([emptyEntry()]);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorToast, setErrorToast] = useState<string[] | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!errorToast) return;
    const t = setTimeout(() => setErrorToast(null), 5000);
    return () => clearTimeout(t);
  }, [errorToast]);
  // Scroll to the first field with an error (club/newClub, then each entry's
  // rider → horse → height → section → days) and surface the floating message.
  function flagErrors(errs: Record<string, string>) {
    setFieldErrors(errs);
    setErrorToast(Object.values(errs));
    const order = ["club", "newClub", ...entries.flatMap((_, i) => [`${i}:rider`, `${i}:horse`, `${i}:height`, `${i}:section`, `${i}:days`])];
    const firstKey = order.find((k) => k in errs) ?? Object.keys(errs)[0];
    if (typeof document !== "undefined" && firstKey) {
      const el = document.getElementById(`err-${firstKey}`);
      if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
    }
  }
  const errInput = (key: string) => input + (fieldErrors[key] ? " border-red-400 ring-2 ring-red-100 focus:border-red-500 focus:ring-red-100" : "");
  const errLabel = (key: string) => label + (fieldErrors[key] ? " text-red-700" : "");
  const clearErr = (...keys: string[]) =>
    setFieldErrors((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const out = { ...prev };
      for (const k of keys) delete out[k];
      return out;
    });
  const clearEntryErrors = (i: number) => clearErr(`${i}:rider`, `${i}:horse`, `${i}:height`, `${i}:section`, `${i}:days`);

  type SubmittedRow = {
    rider: string;
    horse: string;
    height: string;
    section: string;
    days: string[];
    circuit: boolean;
    discount: boolean;
    nomination: boolean;
  };
  const [lastSubmission, setLastSubmission] = useState<{ clubName: string; rows: SubmittedRow[] } | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  const isOther = clubId === OTHER;
  const config = normalizeConfig(event?.config);
  // Training/FC are always selectable for any height (on both forms).
  const sectionsFor = (h: string) => selectableSectionsUnion(config, h);
  const daysForSection = (h: string, s: string) => (s ? daysOfferingSection(config, h, s) : config.days);
  // A day is closed for normal sign-ups once it's closed/committed. The extemp
  // form bypasses this — late additions are its whole purpose.
  const dayClosed = (d: string) => {
    if (extemp) return false;
    const s = event?.day_state?.[d];
    return !!s && (s.signupsOpen === false || s.committed === true);
  };

  // Scroll the confirmation summary into view once it appears
  useEffect(() => {
    if (lastSubmission) confirmRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [lastSubmission]);

  // ---- Load event + clubs ----
  useEffect(() => {
    fetch(`/api/events/${slug}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "No se pudo cargar el evento.");
        setEvent(data.event);
        setClubs(data.clubs ?? []);
      })
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, [slug]);

  // ---- Club selection ----
  function onClubChange(value: string) {
    clearErr("club");
    setFieldErrors({});
    setClubId(value);
    setEntries([emptyEntry()]); // reset entries when club changes
    setLastSubmission(null); // hide any previous confirmation
    if (value === OTHER) {
      setContact({ representative: "", coach: "", phone: "", email: "" });
    } else {
      setNewClubName("");
      const c = clubs.find((x) => x.id === value);
      setContact({
        representative: c?.representative || "",
        coach: c?.coach || "",
        phone: c?.phone || "",
        email: c?.email || "",
      });
    }
    // Load the full roster (all clubs) so any rider/horse can be picked.
    if (riders.length === 0 && horses.length === 0) {
      setRosterLoading(true);
      fetch(`/api/events/${slug}/roster`)
        .then((r) => r.json())
        .then((data) => {
          setRiders(data.riders ?? []);
          setHorses(data.horses ?? []);
        })
        .catch(() => {})
        .finally(() => setRosterLoading(false));
    }
  }

  // ---- Entry helpers ----
  function updateEntry(i: number, patch: Partial<EntryState>) {
    clearEntryErrors(i);
    setEntries((es) =>
      es.map((e, idx) => {
        if (idx !== i) return e;
        const next = { ...e, ...patch };
        if ("height" in patch && !sectionsFor(next.height).includes(next.section)) {
          next.section = "";
        }
        // Keep only days that actually offer the chosen section for this height.
        if (("height" in patch || "section" in patch) && next.section) {
          const ok = new Set(daysForSection(next.height, next.section));
          next.days = next.days.filter((d) => ok.has(d));
        }
        return next;
      })
    );
  }
  const riderItems = useMemo(
    () => riders.map((r) => ({ id: r.id, label: riderName(r), hint: r.hint })).sort(byName((x) => x.label)),
    [riders]
  );
  const horseItems = useMemo(() => horses.map((h) => ({ id: h.id, label: h.name, hint: h.hint, warn: h.warn })), [horses]);

  const addEntry = () => setEntries((es) => [...es, emptyEntry()]);
  const removeEntry = (i: number) =>
    setEntries((es) => (es.length === 1 ? es : es.filter((_, idx) => idx !== i)));
  function toggleDay(i: number, day: string) {
    clearErr(`${i}:days`);
    setEntries((es) =>
      es.map((e, idx) =>
        idx === i ? { ...e, days: e.days.includes(day) ? e.days.filter((d) => d !== day) : [...e.days, day] } : e
      )
    );
  }

  // ---- Submit ----
  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setStatus(null);

    const errs: Record<string, string> = {};
    if (!clubId) errs["club"] = "Seleccione un club.";
    if (isOther && !newClubName.trim()) errs["newClub"] = "Escriba el nombre de su club.";

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const n = i + 1;
      const hasRider = e.riderNew ? e.newRiderFirst.trim() && e.newRiderLast.trim() : !!e.riderId;
      const hasHorse = e.horseNew ? !!e.newHorseName.trim() : !!e.horseId;
      if (!hasRider) errs[`${i}:rider`] = `Participación ${n}: seleccione o cree un jinete.`;
      if (!hasHorse) errs[`${i}:horse`] = `Participación ${n}: seleccione o cree un caballo.`;
      if (!e.height) errs[`${i}:height`] = `Participación ${n}: elija la altura.`;
      if (e.height && !e.section) errs[`${i}:section`] = `Participación ${n}: elija la sección.`;
      if (e.days.length === 0) errs[`${i}:days`] = `Participación ${n}: elija al menos un día.`;
    }

    if (Object.keys(errs).length) {
      flagErrors(errs);
      return;
    }
    setFieldErrors({});
    setErrorToast(null);

    // Build a display summary (resolving names) to show after a successful save
    const summaryRows: SubmittedRow[] = entries.map((e) => {
      const rider = e.riderNew ? `${e.newRiderFirst.trim()} ${e.newRiderLast.trim()}`.trim() : e.riderQuery;
      const horse = e.horseNew ? e.newHorseName.trim() : e.horseQuery;
      return {
        rider,
        horse,
        height: e.height,
        section: e.section,
        days: e.days,
        circuit: e.circuit,
        discount: e.discount,
        nomination: e.nomination,
      };
    });
    const summaryClubName = isOther ? newClubName.trim() : clubs.find((c) => c.id === clubId)?.name ?? "";

    const payloadEntries: EntryInput[] = entries.map((e) => ({
      riderId: e.riderNew ? null : e.riderId,
      newRiderFirst: e.newRiderFirst.trim(),
      newRiderLast: e.newRiderLast.trim(),
      horseId: e.horseNew ? null : e.horseId,
      newHorseName: e.newHorseName.trim(),
      height: e.height,
      section: e.section,
      days: e.days,
      circuit: e.circuit,
      discount: e.discount,
      nomination: e.nomination,
    }));

    setSaving(true);
    try {
      const res = await fetch(`/api/events/${slug}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isOtherClub: isOther,
          clubId: isOther ? null : clubId,
          newClubName: newClubName.trim(),
          contact,
          entries: payloadEntries,
          extemp,
        }),
      });
      const result = await res.json();
      if (!res.ok || result.error) {
        const list = Array.isArray(result.duplicates) && result.duplicates.length
          ? " — " + result.duplicates.join("; ")
          : "";
        throw new Error((result.error || "Error desconocido.") + list);
      }

      const extra = result.clubCreated ? " Su club se guardó para futuros eventos." : "";
      setStatus({ type: "ok", msg: `¡Inscripción enviada! Se registraron ${result.count} participación(es).${extra}` });
      setLastSubmission({ clubName: summaryClubName, rows: summaryRows });
      setEntries([emptyEntry()]);
      setClubId("");
      setNewClubName("");
      setContact({ representative: "", coach: "", phone: "", email: "" });
      setRiders([]);
      setHorses([]);
    } catch (e) {
      const msg = "Error al guardar: " + (e as Error).message;
      setFieldErrors({ _general: msg });
      setErrorToast([msg]);
    } finally {
      setSaving(false);
    }
  }

  // ---- Render ----
  if (loading) return <p className="text-slate-500 dark:text-slate-400">Cargando…</p>;
  if (loadError)
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
        {loadError}
      </div>
    );

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-blue-600 dark:text-blue-400">
          {extemp ? "Inscripción extemporánea" : "Inscripción"}
        </p>
        <h1 className="mt-1 text-3xl font-bold text-slate-900 dark:text-white">{event?.name}</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-300">
          {extemp
            ? "Agregue participaciones de último momento. Las de días ya cerrados quedarán marcadas como extemporáneas."
            : "Seleccione su club, revise los datos de contacto y agregue una fila por cada participación."}
        </p>
        {!extemp && (
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <a href={`${eventPath(slug)}/editar`} className="font-semibold text-blue-600 dark:text-blue-400">
              ¿Ya te inscribiste? Editar tu inscripción →
            </a>
            <a href={`${eventPath(slug)}/extemporaneo`} className="font-semibold text-amber-600">
              Inscripciones/Cancelaciones (Día en Curso) →
            </a>
          </p>
        )}
      </header>

      {status && (
        <div
          className={
            "mb-5 rounded-lg border px-4 py-3 text-sm font-semibold " +
            (status.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800")
          }
        >
          {status.msg}
        </div>
      )}

      {mounted && errorToast && errorToast.length > 0 && createPortal(
        <div className="pointer-events-none fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl border-2 border-red-400 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-red-700">
                <span aria-hidden className="text-xl">⚠️</span> Falta corregir
              </h3>
              <button type="button" onClick={() => setErrorToast(null)} className="rounded-md px-2 text-lg font-bold text-slate-400 hover:text-slate-700" aria-label="Cerrar">✕</button>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-slate-800">
              {errorToast.map((m, idx) => (
                <li key={idx}>{m}</li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-400">Los campos con problema están marcados en rojo.</p>
          </div>
        </div>,
        document.body
      )}

      <form onSubmit={onSubmit} className="space-y-5">
        {/* CLUB */}
        <section className={card}>
          <h2 className="mb-1 text-lg font-semibold text-slate-900">Datos del Club</h2>
          <p className="mb-4 text-sm text-slate-500">
            Seleccione su club para autocompletar el contacto. Puede editarlo si es necesario.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div id="err-club">
              <label className={errLabel("club")}>Club {req}</label>
              <select className={errInput("club")} title={fieldErrors["club"]} value={clubId} onChange={(e) => onClubChange(e.target.value)} required>
                <option value="" disabled>
                  Seleccione su club…
                </option>
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value={OTHER}>Otro — mi club no está en la lista</option>
              </select>
            </div>
            {isOther && (
              <div id="err-newClub">
                <label className={errLabel("newClub")}>Nombre de su club {req}</label>
                <input
                  className={errInput("newClub")}
                  title={fieldErrors["newClub"]}
                  value={newClubName}
                  onChange={(e) => { clearErr("newClub"); setNewClubName(e.target.value); }}
                  placeholder="Escriba el nombre del club"
                  required
                />
              </div>
            )}
            <div>
              <label className={label}>Representante {req}</label>
              <input
                className={input}
                value={contact.representative}
                onChange={(e) => setContact({ ...contact, representative: e.target.value })}
                required
              />
            </div>
            <div>
              <label className={label}>Entrenador / Coach</label>
              <input
                className={input}
                value={contact.coach}
                onChange={(e) => setContact({ ...contact, coach: e.target.value })}
              />
            </div>
            <div>
              <label className={label}>Teléfono {req}</label>
              <input
                className={input}
                type="tel"
                value={contact.phone}
                onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                required
              />
            </div>
            <div>
              <label className={label}>Correo electrónico {req}</label>
              <input
                className={input}
                type="email"
                value={contact.email}
                onChange={(e) => setContact({ ...contact, email: e.target.value })}
                required
              />
            </div>
          </div>
        </section>

        {/* ENTRIES */}
        <section className={card}>
          <div className="mb-1 flex items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-900">Participaciones</h2>
            <CountPills
              counts={summarizeCounts(
                entries.map((e) => ({
                  riderId: e.riderNew ? null : e.riderId,
                  riderName: e.riderNew ? `${e.newRiderFirst} ${e.newRiderLast}` : e.riderId ? e.riderQuery : "",
                  horseId: e.horseNew ? null : e.horseId,
                  horseName: e.horseNew ? e.newHorseName : e.horseId ? e.horseQuery : "",
                  starts: e.days.length,
                }))
              )}
            />
          </div>
          <p className="mb-4 text-sm text-slate-500">
            {clubId
              ? "Elija un jinete y caballo (o cree uno nuevo). La sección depende de la altura."
              : "Seleccione un club primero."}
            {rosterLoading ? " · Cargando roster…" : ""}
          </p>

          <div className="space-y-4">
            {entries.map((e, i) => {
              const allowed = e.height ? sectionsFor(e.height) : [];
              return (
                <div key={i} className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm font-bold tracking-wide text-blue-700">Participación {i + 1}</span>
                    <button
                      type="button"
                      onClick={() => removeEntry(i)}
                      className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Eliminar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* Rider */}
                    <div id={`err-${i}:rider`}>
                      <label className={errLabel(`${i}:rider`)}>Jinete {req}</label>
                      <Combobox
                        disabled={!clubId}
                        invalid={!!fieldErrors[`${i}:rider`]}
                        title={fieldErrors[`${i}:rider`]}
                        placeholder="Escriba para buscar…"
                        query={e.riderQuery}
                        items={riderItems}
                        onQueryChange={(text) => updateEntry(i, { riderQuery: text, riderId: null, riderNew: false })}
                        onSelectExisting={(id, lbl) =>
                          updateEntry(i, {
                            riderId: id,
                            riderQuery: lbl,
                            riderNew: false,
                            newRiderFirst: "",
                            newRiderLast: "",
                          })
                        }
                        onCreateNew={(text) => {
                          const parts = text.split(/\s+/);
                          updateEntry(i, {
                            riderNew: true,
                            riderId: null,
                            riderQuery: text,
                            newRiderFirst: parts[0] ?? "",
                            newRiderLast: parts.slice(1).join(" "),
                          });
                        }}
                        createLabel={(t) => `Crear nuevo jinete: “${t}”`}
                      />
                      {e.riderNew && (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <input
                            className={input}
                            placeholder="Nombre"
                            value={e.newRiderFirst}
                            onChange={(ev) => updateEntry(i, { newRiderFirst: ev.target.value })}
                          />
                          <input
                            className={input}
                            placeholder="Apellido"
                            value={e.newRiderLast}
                            onChange={(ev) => updateEntry(i, { newRiderLast: ev.target.value })}
                          />
                        </div>
                      )}
                    </div>

                    {/* Horse */}
                    <div id={`err-${i}:horse`}>
                      <label className={errLabel(`${i}:horse`)}>Caballo {req}</label>
                      <Combobox
                        disabled={!clubId}
                        invalid={!!fieldErrors[`${i}:horse`]}
                        title={fieldErrors[`${i}:horse`]}
                        placeholder="Escriba para buscar…"
                        query={e.horseQuery}
                        items={horseItems}
                        onQueryChange={(text) => updateEntry(i, { horseQuery: text, horseId: null, horseNew: false })}
                        onSelectExisting={(id, lbl) =>
                          updateEntry(i, { horseId: id, horseQuery: lbl, horseNew: false, newHorseName: "" })
                        }
                        onCreateNew={(text) =>
                          updateEntry(i, { horseNew: true, horseId: null, horseQuery: text, newHorseName: text })
                        }
                        createLabel={(t) => `Crear nuevo caballo: “${t}”`}
                      />
                      {e.horseNew && (
                        <p className="mt-1.5 text-xs font-medium text-blue-700">Se creará un nuevo caballo: “{e.newHorseName}”.</p>
                      )}
                      <CogginsNotice horse={e.horseId ? horses.find((h) => h.id === e.horseId) : null} isNew={e.horseNew} name={e.newHorseName} />
                    </div>

                    {/* Height */}
                    <div id={`err-${i}:height`}>
                      <label className={errLabel(`${i}:height`)}>Altura {req}</label>
                      <select
                        className={errInput(`${i}:height`)}
                        title={fieldErrors[`${i}:height`]}
                        value={e.height}
                        onChange={(ev) => updateEntry(i, { height: ev.target.value })}
                      >
                        <option value="" disabled>
                          Seleccione…
                        </option>
                        {config.heights.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Section */}
                    <div id={`err-${i}:section`}>
                      <label className={errLabel(`${i}:section`)}>Sección {req}</label>
                      <select
                        className={errInput(`${i}:section`)}
                        title={fieldErrors[`${i}:section`]}
                        value={e.section}
                        disabled={!e.height}
                        onChange={(ev) => updateEntry(i, { section: ev.target.value })}
                      >
                        <option value="" disabled>
                          {e.height ? "Seleccione…" : "Elija altura primero"}
                        </option>
                        {allowed.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Days (from event config) */}
                  <div
                    id={`err-${i}:days`}
                    title={fieldErrors[`${i}:days`]}
                    className={"mt-3 flex flex-wrap items-center gap-3 rounded-lg " + (fieldErrors[`${i}:days`] ? "border border-red-400 bg-red-50/60 p-2 ring-2 ring-red-100" : "")}
                  >
                    <span className="text-sm font-semibold text-slate-700">Días {req}</span>
                    {config.days.map((d) => {
                      const on = e.days.includes(d);
                      const closed = dayClosed(d);
                      const notOffered = !!e.section && !daysForSection(e.height, e.section).includes(d);
                      const disabled = closed || notOffered;
                      const title = closed
                        ? "Inscripciones cerradas para este día"
                        : notOffered
                          ? `La sección ${e.section} no está disponible este día`
                          : undefined;
                      return (
                        <label
                          key={d}
                          title={title}
                          className={
                            "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold " +
                            (disabled
                              ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through"
                              : "cursor-pointer " + (on
                                ? "border-blue-600 bg-blue-50 text-blue-800"
                                : "border-slate-300 bg-white text-slate-700"))
                          }
                        >
                          <input
                            type="checkbox"
                            className="accent-blue-600"
                            checked={on}
                            disabled={disabled}
                            onChange={() => toggleDay(i, d)}
                          />
                          {d}{closed ? " (cerrado)" : notOffered ? " (no disp.)" : ""}
                        </label>
                      );
                    })}
                  </div>

                  {/* Optional toggles (shown only if the event uses them) */}
                  {(config.fields.circuit || config.fields.discount || config.fields.nomination) && (
                    <div className="mt-3 flex flex-wrap gap-5">
                      {config.fields.circuit && (
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            className="accent-emerald-600"
                            checked={e.circuit}
                            onChange={(ev) => updateEntry(i, { circuit: ev.target.checked })}
                          />
                          Inscrito en el circuito
                        </label>
                      )}
                      {config.fields.nomination && (
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            className="accent-emerald-600"
                            checked={e.nomination}
                            onChange={(ev) => updateEntry(i, { nomination: ev.target.checked })}
                          />
                          Nominación
                        </label>
                      )}
                      {config.fields.discount && (
                        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            className="accent-emerald-600"
                            checked={e.discount}
                            onChange={(ev) => updateEntry(i, { discount: ev.target.checked })}
                          />
                          Aplica descuento
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={addEntry}
            disabled={!clubId}
            className="mt-4 rounded-lg bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
          >
            + Agregar participación
          </button>
        </section>

        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">Los datos se guardan al enviar.</span>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Enviando…" : "Enviar inscripción"}
          </button>
        </div>
      </form>

      {/* Bottom confirmation: banner + summary table of what was just sent */}
      {lastSubmission && (
        <div ref={confirmRef} className="mt-8 scroll-mt-6">
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            ¡Inscripción enviada! Se registraron {lastSubmission.rows.length} participación(es) para{" "}
            {lastSubmission.clubName}.
          </div>
          <section className={card}>
            <h2 className="mb-3 text-lg font-semibold text-slate-900">Resumen enviado</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-slate-900">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Jinete</th>
                    <th className="py-2 pr-3">Caballo</th>
                    <th className="py-2 pr-3">Altura</th>
                    <th className="py-2 pr-3">Sección</th>
                    <th className="py-2 pr-3">Días</th>
                    {config.fields.circuit && <th className="py-2 pr-3">Circuito</th>}
                    {config.fields.nomination && <th className="py-2 pr-3">Nominación</th>}
                    {config.fields.discount && <th className="py-2 pr-3">Descuento</th>}
                  </tr>
                </thead>
                <tbody>
                  {lastSubmission.rows.map((r, idx) => (
                    <tr key={idx} className="border-b border-slate-100">
                      <td className="py-2 pr-3">{r.rider}</td>
                      <td className="py-2 pr-3">{r.horse}</td>
                      <td className="py-2 pr-3">{r.height}</td>
                      <td className="py-2 pr-3">{r.section}</td>
                      <td className="py-2 pr-3">{r.days.join(" + ") || "—"}</td>
                      {config.fields.circuit && <td className="py-2 pr-3">{r.circuit ? "Sí" : "No"}</td>}
                      {config.fields.nomination && <td className="py-2 pr-3">{r.nomination ? "Sí" : "No"}</td>}
                      {config.fields.discount && <td className="py-2 pr-3">{r.discount ? "Sí" : "No"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
