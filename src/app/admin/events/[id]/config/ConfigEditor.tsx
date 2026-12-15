"use client";
import { eventYear, parseEventSlug, slugPart } from "@/lib/events/slug";
import { eventPath } from "@/lib/events/slug";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { resolvePointsSectionsByHeight, type EventConfig, type EventStandingsConfig, type MixedSection, type FeeRule } from "@/lib/events/config";
import { saveEventConfigAction } from "./actions";
import { saveSeriesDefaultsAction } from "@/app/admin/circuitos/actions";
import ApplyCircuitDefaultsButton from "./ApplyCircuitDefaultsButton";

type ScopeMode = "inherit" | "on" | "off";

const card = "rounded-xl border border-slate-200 bg-white p-6 shadow-sm";
const input =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100";
const h2 = "text-base font-semibold text-slate-900";

// Editable ordered list of strings (used for heights, sections, days).
function ListEditor({
  title,
  hint,
  items,
  onChange,
}: {
  title: string;
  hint?: string;
  items: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  function add() {
    const v = draft.trim();
    if (!v || items.includes(v)) return;
    onChange([...items, v]);
    setDraft("");
  }
  function remove(i: number) {
    onChange(items.filter((_, idx) => idx !== i));
  }
  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  }
  return (
    <div>
      <h3 className={h2}>{title}</h3>
      {hint && <p className="mb-2 text-xs text-slate-500">{hint}</p>}
      <div className="mt-2 space-y-1.5">
        {items.map((it, i) => (
          <div key={it} className="flex items-center gap-2">
            <span className="flex-1 rounded-md bg-slate-50 px-3 py-1.5 text-sm text-slate-800">{it}</span>
            <button type="button" onClick={() => move(i, -1)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">↑</button>
            <button type="button" onClick={() => move(i, 1)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">↓</button>
            <button type="button" onClick={() => remove(i)} className="rounded border border-red-200 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50">Eliminar</button>
          </div>
        ))}
        {items.length === 0 && <p className="text-sm text-slate-400">Sin elementos.</p>}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          className={input + " flex-1"}
          value={draft}
          placeholder="Agregar…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" onClick={add} className="rounded-lg bg-blue-50 px-4 text-sm font-semibold text-blue-700 hover:bg-blue-100">
          Agregar
        </button>
      </div>
    </div>
  );
}

export default function ConfigEditor({
  eventId,
  eventSlug,
  initialName,
  initialIsOpen,
  initialSaturdayDate,
  initialSundayDate,
  initialPdfLogo,
  initialConfig,
  initialSeriesId,
  regions,
  series,
  mode = "event",
  seriesDefaultsId,
  seriesName,
}: {
  mode?: "event" | "series";
  seriesDefaultsId?: string;
  seriesName?: string;
  eventId: string;
  eventSlug: string;
  initialName: string;
  initialIsOpen: boolean;
  initialSaturdayDate: string | null;
  initialSundayDate: string | null;
  initialPdfLogo: string | null;
  initialConfig: EventConfig;
  initialSeriesId: string | null;
  regions: { id: string; name: string }[];
  series: { id: string; name: string; region_id: string; slug?: string | null }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [slugShow, setSlugShow] = useState(parseEventSlug(eventSlug)?.show ?? eventSlug);
  const [isOpen, setIsOpen] = useState(initialIsOpen);
  const [saturdayDate, setSaturdayDate] = useState(initialSaturdayDate ?? "");
  const [sundayDate, setSundayDate] = useState(initialSundayDate ?? "");
  const [headerTitle, setHeaderTitle] = useState(initialConfig.header.title);
  const [headerSubtitle, setHeaderSubtitle] = useState(initialConfig.header.subtitle);
  const [pdfLogo, setPdfLogo] = useState(initialPdfLogo ?? "");
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const [heights, setHeights] = useState<string[]>(initialConfig.heights);
  const [sections, setSections] = useState<string[]>(initialConfig.sections);
  const [days, setDays] = useState<string[]>(initialConfig.days);
  const [sectionsByHeight, setSectionsByHeight] = useState<Record<string, string[]>>(initialConfig.sectionsByHeight);
  const [sectionsByHeightDay, setSectionsByHeightDay] = useState<Record<string, Record<string, string[]>>>(initialConfig.sectionsByHeightDay);
  const [inactiveByDay, setInactiveByDay] = useState<Record<string, string[]>>(initialConfig.inactiveByDay);
  const [classOrderByDay, setClassOrderByDay] = useState<Record<string, string[]>>(initialConfig.classOrderByDay);
  const [orderDay, setOrderDay] = useState<string>(initialConfig.days[0] ?? "");
  const [orderDragIdx, setOrderDragIdx] = useState<number | null>(null);
  const [editDay, setEditDay] = useState<string>(initialConfig.days[0] ?? "");
  const [fields, setFields] = useState(initialConfig.fields);
  // Billing
  const [nominationFee, setNominationFee] = useState(String(initialConfig.pricing.nominationFee));
  const [entryFeeDefault, setEntryFeeDefault] = useState(String(initialConfig.pricing.entryFeeDefault));
  const [priceByHeight, setPriceByHeight] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const h of initialConfig.heights) {
      const v = initialConfig.pricing.entryFeeByHeight[h];
      o[h] = v != null ? String(v) : "";
    }
    return o;
  });
  const [nominationExempt, setNominationExempt] = useState<string[]>(initialConfig.pricing.nominationExempt);
  const [nominationBasis, setNominationBasis] = useState<"rider" | "pair">(initialConfig.pricing.nominationBasis);
  const [nominationMandatory, setNominationMandatory] = useState(initialConfig.pricing.nominationMandatory);
  const [nominationExemptExcept, setNominationExemptExcept] = useState<Record<string, string[]>>(initialConfig.pricing.nominationExemptExcept);
  const [cancelMode, setCancelMode] = useState<"credit" | "fee" | "no_refund">(initialConfig.pricing.cancellation.mode);
  const [cancelFee, setCancelFee] = useState(String(initialConfig.pricing.cancellation.fee));
  const [discountMode, setDiscountMode] = useState<"percent" | "flat">(initialConfig.pricing.discount.mode);
  const [discountValue, setDiscountValue] = useState(String(initialConfig.pricing.discount.value));
  const [discountWaives, setDiscountWaives] = useState(initialConfig.pricing.discount.waivesNomination);
  const [extempSections, setExtempSections] = useState<string[]>(initialConfig.extempSections);
  const [sectionFeeRules, setSectionFeeRules] = useState<Record<string, FeeRule>>(initialConfig.pricing.sectionFeeRules ?? {});
  const [extempFeeRule, setExtempFeeRule] = useState<FeeRule>(initialConfig.pricing.extempFeeRule ?? { mode: "same", value: 0 });
  const [mixedClasses, setMixedClasses] = useState<Record<string, MixedSection[]>>(initialConfig.mixedClasses ?? {});
  function toggleMixed(height: string, on: boolean) {
    const parts = height.split("/").map((x) => x.trim()).filter(Boolean);
    const initial: MixedSection[] = (parts.length >= 2 ? parts : ["", ""]).map((section) => ({ section, speed: 350 }));
    setMixedClasses((prev) => {
      const out = { ...prev };
      if (on) out[height] = initial;
      else delete out[height];
      return out;
    });
    setPointsSections((prev) => ({ ...prev, [height]: on ? initial.map((m) => m.section) : [] }));
  }
  function updateMixed(height: string, idx: number, patch: Partial<MixedSection>) {
    setMixedClasses((prev) => ({ ...prev, [height]: (prev[height] ?? []).map((m, i) => (i === idx ? { ...m, ...patch } : m)) }));
  }
  function addMixedPart(height: string) {
    setMixedClasses((prev) => ({ ...prev, [height]: [...(prev[height] ?? []), { section: "", speed: 350 }] }));
  }
  function removeMixedPart(height: string, idx: number) {
    setMixedClasses((prev) => ({ ...prev, [height]: (prev[height] ?? []).filter((_, i) => i !== idx) }));
  }
  function moveMixed(height: string, idx: number) {
    setMixedClasses((prev) => {
      const list = [...(prev[height] ?? [])];
      if (idx <= 0 || idx >= list.length) return prev;
      [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
      return { ...prev, [height]: list };
    });
  }
  const mixedNamesOf = (h: string) => [...new Set((mixedClasses[h] ?? []).map((m) => m.section.trim()).filter(Boolean))];
  const isMixed = (h: string) => mixedNamesOf(h).length >= 2;

  // Region + circuit (series) assignment
  const initialRegionId = initialSeriesId ? series.find((s) => s.id === initialSeriesId)?.region_id ?? "" : "";
  const [regionId, setRegionId] = useState(initialRegionId);
  const [seriesId, setSeriesId] = useState(initialSeriesId ?? "");
  const seriesSlug = series.find((x) => x.id === seriesId)?.slug ?? null;
  const urlYear = eventYear(saturdayDate, sundayDate);
  const urlPrefix = seriesSlug && urlYear ? `/${seriesSlug}/${urlYear}/` : null;
  const seriesInRegion = series.filter((s) => s.region_id === regionId);
  function onRegionChange(id: string) {
    setRegionId(id);
    if (!series.some((s) => s.id === seriesId && s.region_id === id)) setSeriesId("");
  }
  // Standings (championship points) — per-event override
  const initSt = initialConfig.standings;
  const modeOf = (s?: { enabled?: boolean }): ScopeMode => (s?.enabled === true ? "on" : s?.enabled === false ? "off" : "inherit");
  const [miniMode, setMiniMode] = useState<ScopeMode>(modeOf(initSt?.mini_series));
  const [miniBasis, setMiniBasis] = useState<"class" | "registered">(initSt?.mini_series?.basis ?? "class");
  const [miniElig, setMiniElig] = useState<"all" | "circuit">(initSt?.mini_series?.eligibility ?? "all");
  const [miniCap, setMiniCap] = useState<"first_class" | "none">(initSt?.mini_series?.per_day_cap ?? "none");
  const [seasonMode, setSeasonMode] = useState<ScopeMode>(modeOf(initSt?.season));
  const [seasonBasis, setSeasonBasis] = useState<"class" | "registered">(initSt?.season?.basis ?? "registered");
  const [seasonElig, setSeasonElig] = useState<"all" | "circuit">(initSt?.season?.eligibility ?? "all");
  const [seasonCap, setSeasonCap] = useState<"first_class" | "none">(initSt?.season?.per_day_cap ?? "first_class");
  const [miniDays, setMiniDays] = useState<string[]>(initSt?.mini_series?.days ?? []);
  const [seasonDays, setSeasonDays] = useState<string[]>(initSt?.season?.days ?? []);
  const [riderOverride, setRiderOverride] = useState<boolean>(Array.isArray(initSt?.rider_points_heights));
  const [riderHeights, setRiderHeights] = useState<string[]>(initSt?.rider_points_heights ?? []);
  // Which sections earn championship points at each height (weekend + season).
  const [pointsSections, setPointsSections] = useState<Record<string, string[]>>(resolvePointsSectionsByHeight(initialConfig));
  const togglePointsSection = (h: string, s: string) =>
    setPointsSections((prev) => {
      const cur = prev[h] ?? [];
      const next = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s];
      return { ...prev, [h]: next };
    });
  const toggleRiderHeight = (h: string) =>
    setRiderHeights((prev) => (prev.includes(h) ? prev.filter((x) => x !== h) : [...prev, h]));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const copyFeeToAll = () =>
    setPriceByHeight(() => Object.fromEntries(heights.map((h) => [h, entryFeeDefault])));
  const toggleExempt = (key: string) =>
    setNominationExempt((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  const toggleExcept = (section: string, height: string) =>
    setNominationExemptExcept((prev) => {
      const cur = prev[section] ?? [];
      const next = cur.includes(height) ? cur.filter((h) => h !== height) : [...cur, height];
      const out = { ...prev };
      if (next.length) out[section] = next; else delete out[section];
      return out;
    });

  // Keep height/section keys in sync when those lists change
  function setHeightsSynced(next: string[]) {
    setHeights(next);
    setSectionsByHeight((prev) => {
      const out: Record<string, string[]> = {};
      for (const h of next) if (prev[h]) out[h] = prev[h];
      return out;
    });
  }
  function setSectionsSynced(next: string[]) {
    setSections(next);
    setSectionsByHeight((prev) => {
      const out: Record<string, string[]> = {};
      for (const h of Object.keys(prev)) {
        const kept = prev[h].filter((s) => next.includes(s));
        if (kept.length) out[h] = kept;
      }
      return out;
    });
    setSectionsByHeightDay((prev) => {
      const out: Record<string, Record<string, string[]>> = {};
      for (const d of Object.keys(prev)) {
        const perH: Record<string, string[]> = {};
        for (const h of Object.keys(prev[d])) {
          const kept = prev[d][h].filter((s) => next.includes(s));
          if (kept.length) perH[h] = kept;
        }
        if (Object.keys(perH).length) out[d] = perH;
      }
      return out;
    });
  }
  const isDayOverridden = (day: string, height: string) => Array.isArray(sectionsByHeightDay[day]?.[height]);
  function toggleDayOverride(day: string, height: string, on: boolean) {
    setSectionsByHeightDay((prev) => {
      const out = { ...prev };
      const perH = { ...(out[day] ?? {}) };
      if (on) perH[height] = [...(sectionsByHeight[height] ?? [])];
      else delete perH[height];
      if (Object.keys(perH).length) out[day] = perH;
      else delete out[day];
      return out;
    });
  }
  function toggleDaySection(day: string, height: string, section: string) {
    setSectionsByHeightDay((prev) => {
      const out = { ...prev };
      const perH = { ...(out[day] ?? {}) };
      const cur = perH[height] ?? [];
      const next = cur.includes(section) ? cur.filter((s) => s !== section) : [...cur, section];
      if (next.length) perH[height] = next;
      else delete perH[height];
      if (Object.keys(perH).length) out[day] = perH;
      else delete out[day];
      return out;
    });
  }
  // Column "Todos" for the per-day grid: set/clear a section for every active
  // prueba on that day, personalizing rows as needed.
  function setDaySectionForAll(day: string, section: string, check: boolean) {
    setSectionsByHeightDay((prev) => {
      const out = { ...prev };
      const perH = { ...(out[day] ?? {}) };
      for (const h of heights) {
        if (inactiveByDay[day]?.includes(h)) continue;
        const base = perH[h] !== undefined ? perH[h] : [...(sectionsByHeight[h] ?? [])];
        const next = check ? (base.includes(section) ? base : [...base, section]) : base.filter((s) => s !== section);
        if (next.length) perH[h] = next;
        else delete perH[h];
      }
      if (Object.keys(perH).length) out[day] = perH;
      else delete out[day];
      return out;
    });
  }
  const sectionsForHeightDayLocal = (day: string, height: string) => {
    if (isMixed(height)) return mixedNamesOf(height);
    const ov = sectionsByHeightDay[day]?.[height];
    return Array.isArray(ov) && ov.length ? ov : sectionsByHeight[height] ?? [];
  };
  const orderForDay = (day: string) => {
    const first = days[0];
    const base = classOrderByDay[day]?.length
      ? classOrderByDay[day]
      : classOrderByDay[first]?.length
        ? classOrderByDay[first]
        : heights;
    const valid = base.filter((h) => heights.includes(h));
    return [...valid, ...heights.filter((h) => !valid.includes(h))];
  };
  const setOrderForDay = (day: string, next: string[]) => setClassOrderByDay((prev) => ({ ...prev, [day]: next }));
  const moveOrder = (day: string, i: number, dir: -1 | 1) => {
    const arr = orderForDay(day);
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    const next = [...arr];
    [next[i], next[j]] = [next[j], next[i]];
    setOrderForDay(day, next);
  };
  const dropOrder = (day: string, to: number) => {
    if (orderDragIdx === null || orderDragIdx === to) return setOrderDragIdx(null);
    const arr = orderForDay(day);
    const next = [...arr];
    const [moved] = next.splice(orderDragIdx, 1);
    next.splice(to, 0, moved);
    setOrderDragIdx(null);
    setOrderForDay(day, next);
  };
  const isActiveDay = (day: string, height: string) => !(inactiveByDay[day]?.includes(height) ?? false);
  function toggleActiveDay(day: string, height: string, active: boolean) {
    setInactiveByDay((prev) => {
      const out = { ...prev };
      const cur = out[day] ?? [];
      if (active) {
        const next = cur.filter((h) => h !== height);
        if (next.length) out[day] = next;
        else delete out[day];
      } else if (!cur.includes(height)) {
        out[day] = [...cur, height];
      }
      return out;
    });
  }
  const toggleSeriesDay = (scope: "mini" | "season", day: string) => {
    const setter = scope === "mini" ? setMiniDays : setSeasonDays;
    setter((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };
  function toggleHeightSection(height: string, section: string) {
    setSectionsByHeight((prev) => {
      const current = prev[height] ?? [];
      const nextArr = current.includes(section) ? current.filter((s) => s !== section) : [...current, section];
      const out = { ...prev };
      if (nextArr.length === 0) delete out[height];
      else out[height] = nextArr;
      return out;
    });
  }
  // Check/uncheck a section for every height at once (the column "Todos").
  function setSectionForAll(section: string, check: boolean) {
    setSectionsByHeight((prev) => {
      const out: Record<string, string[]> = { ...prev };
      for (const h of heights) {
        const cur = out[h] ?? [];
        if (check) {
          if (!cur.includes(section)) out[h] = [...cur, section];
        } else {
          const next = cur.filter((s) => s !== section);
          if (next.length) out[h] = next;
          else delete out[h];
        }
      }
      return out;
    });
  }

  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    setLogoErr(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) {
      setLogoErr("Use una imagen PNG o JPG.");
      return;
    }
    if (file.size > 1_500_000) {
      setLogoErr("La imagen es muy grande (máx ~1.5 MB).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPdfLogo(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  function buildStandings(): EventStandingsConfig | undefined {
    const out: EventStandingsConfig = {};
    const validMiniDays = miniDays.filter((d) => days.includes(d));
    const validSeasonDays = seasonDays.filter((d) => days.includes(d));
    if (miniMode !== "inherit") out.mini_series = miniMode === "on" ? { enabled: true, basis: miniBasis, eligibility: miniElig, per_day_cap: miniCap, ...(validMiniDays.length ? { days: validMiniDays } : {}) } : { enabled: false };
    if (seasonMode !== "inherit") out.season = seasonMode === "on" ? { enabled: true, basis: seasonBasis, eligibility: seasonElig, per_day_cap: seasonCap, ...(validSeasonDays.length ? { days: validSeasonDays } : {}) } : { enabled: false };
    if (riderOverride) out.rider_points_heights = riderHeights;
    // Persist the per-height scoring sections, filtered to current heights/sections.
    const psbh: Record<string, string[]> = {};
    for (const h of heights) {
      psbh[h] = isMixed(h)
        ? ((pointsSections[h] ?? []).length ? mixedNamesOf(h) : [])
        : (pointsSections[h] ?? []).filter((s) => sections.includes(s));
    }
    out.points_sections_by_height = psbh;
    return Object.keys(out).length ? out : undefined;
  }

  async function save() {
    setStatus(null);
    setSaving(true);
    const def = Number(entryFeeDefault) || 0;
    const entryFeeByHeight: Record<string, number> = {};
    for (const h of heights) {
      const v = Number(priceByHeight[h]);
      if (priceByHeight[h]?.trim() && Number.isFinite(v) && v !== def) entryFeeByHeight[h] = v;
    }
    const config: EventConfig = {
      heights,
      sections,
      sectionsByHeight,
      sectionsByHeightDay: Object.fromEntries(
        Object.entries(sectionsByHeightDay).filter(([d]) => days.includes(d)).map(([d, perH]) => [
          d,
          Object.fromEntries(Object.entries(perH).filter(([h]) => heights.includes(h) && perH[h].length)),
        ]).filter(([, perH]) => Object.keys(perH as Record<string, string[]>).length)
      ),
      inactiveByDay: Object.fromEntries(
        Object.entries(inactiveByDay)
          .filter(([d]) => days.includes(d))
          .map(([d, hs]) => [d, hs.filter((h) => heights.includes(h))])
          .filter(([, hs]) => (hs as string[]).length)
      ),
      classOrderByDay: Object.fromEntries(
        Object.entries(classOrderByDay)
          .filter(([d]) => days.includes(d))
          .map(([d, hs]) => [d, hs.filter((h) => heights.includes(h))])
          .filter(([, hs]) => (hs as string[]).length)
      ),
      days,
      fields,
      header: { title: headerTitle, subtitle: headerSubtitle },
      pricing: {
        nominationFee: Number(nominationFee) || 0,
        nominationMandatory,
        entryFeeDefault: def,
        entryFeeByHeight,
        nominationBasis,
        nominationExempt,
        // Keep exceptions only for sections that are still exempt sections.
        nominationExemptExcept: Object.fromEntries(
          Object.entries(nominationExemptExcept).filter(([s]) => nominationExempt.includes(s) && sections.includes(s))
        ),
        cancellation: { mode: cancelMode, fee: Number(cancelFee) || 0 },
        discount: { mode: discountMode, value: Number(discountValue) || 0, waivesNomination: discountWaives },
        sectionFeeRules: Object.fromEntries(Object.entries(sectionFeeRules).filter(([sec, r]) => extempSections.includes(sec) && r.mode !== "same")),
        extempFeeRule,
      },
      extempSections,
      mixedClasses: Object.fromEntries(
        Object.entries(mixedClasses)
          .filter(([h]) => heights.includes(h))
          .map(([h, list]) => [h, list.map((m) => ({ ...m, section: m.section.trim() })).filter((m) => m.section)])
          .filter(([, list]) => (list as MixedSection[]).length >= 2)
      ),
      standings: buildStandings(),
    };
    const res = mode === "series" && seriesDefaultsId
      ? await saveSeriesDefaultsAction(seriesDefaultsId, config)
      : await saveEventConfigAction(eventId, {
      name,
      isOpen,
      saturdayDate: saturdayDate || null,
      sundayDate: sundayDate || null,
      pdfLogo: pdfLogo || null,
      seriesId: seriesId || null,
      slugShow,
      config,
    });
    setSaving(false);
    if (res && res.ok) {
      setStatus({ type: "ok", msg: res.message ?? "Guardado." });
      router.refresh();
    } else {
      setStatus({ type: "err", msg: res?.message ?? "No se pudo guardar." });
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {mode === "series" ? (
        <div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white">Configuración por defecto{seriesName ? ` · ${seriesName}` : ""}</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Los eventos nuevos de este circuito empiezan con estos valores. Cada evento se puede ajustar después.
          </p>
        </div>
      ) : (
        <div>
          <Link href={`/admin/events/${eventId}`} className="text-sm text-blue-600 dark:text-blue-400">
            ← Volver al evento
          </Link>
          <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">Configuración del evento</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Define qué campos y opciones aparecen en la hoja de inscripción pública.{" "}
            <span className="font-mono">{eventPath(eventSlug)}</span>
          </p>
          {initialSeriesId && (
            <div className="mt-2">
              <ApplyCircuitDefaultsButton eventId={eventId} />
            </div>
          )}
        </div>
      )}

      {status && (
        <div
          className={
            "rounded-lg border px-4 py-3 text-sm font-semibold " +
            (status.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800")
          }
        >
          {status.msg}
        </div>
      )}

      {mode === "event" && (
        <>
      <section className={card}>
        <h3 className={h2}>Evento</h3>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Nombre</label>
            <input className={input + " w-full"} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" className="accent-blue-600" checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} />
            Inscripciones abiertas
          </label>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Fecha de inicio</label>
            <input
              type="date"
              className={input + " w-full"}
              value={saturdayDate}
              onChange={(e) => setSaturdayDate(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Fecha de fin</label>
            <input
              type="date"
              className={input + " w-full"}
              value={sundayDate}
              onChange={(e) => setSundayDate(e.target.value)}
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Las fechas se muestran en la página pública de inscripciones. Déjelas en blanco si aún no las define.
        </p>
        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-semibold text-slate-700">URL del concurso</label>
          <div className="flex items-center gap-1">
            {urlPrefix && <span className="font-mono text-sm text-slate-500">{urlPrefix}</span>}
            <input
              className={input + " flex-1 font-mono"}
              value={slugShow}
              onChange={(e) => setSlugShow(e.target.value)}
              placeholder="fecha-1"
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {urlPrefix
              ? `Quedará como ${urlPrefix}${slugPart(slugShow) || "…"}`
              : "Asigna circuito y fecha de inicio para usar /circuito/año/concurso."}{" "}
            Cambiarla rompe los enlaces que ya se hayan compartido.
          </p>
        </div>
      </section>

      {/* Region + circuit assignment */}
      {regions.length > 0 && (
        <section className={card}>
          <h3 className={h2}>Región y Circuito</h3>
          <p className="mb-3 text-xs text-slate-500">
            Asigna este evento a una región y, si aplica, a un circuito (serie). El circuito define las reglas de puntos.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Región</label>
              <select className={input + " w-full"} value={regionId} onChange={(e) => onRegionChange(e.target.value)}>
                <option value="">— Seleccione —</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Circuito</label>
              <select
                className={input + " w-full"}
                value={seriesId}
                onChange={(e) => setSeriesId(e.target.value)}
                disabled={!regionId || seriesInRegion.length === 0}
              >
                <option value="">{!regionId ? "Elija región primero" : seriesInRegion.length ? "— Sin circuito —" : "No hay circuitos en esta región"}</option>
                {seriesInRegion.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
      )}

        </>
      )}

      {/* PDF header / branding */}
      <section className={card}>
        <h3 className={h2}>Encabezado del PDF</h3>
        <p className="mb-3 text-xs text-slate-500">
          Aparece arriba de cada hoja al exportar a PDF (logo, título y subtítulo). El nombre del evento y las fechas se
          muestran automáticamente.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Título (opcional)</label>
            <input
              className={input + " w-full"}
              value={headerTitle}
              placeholder={name || "Nombre del evento"}
              onChange={(e) => setHeaderTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Subtítulo (opcional)</label>
            <input
              className={input + " w-full"}
              value={headerSubtitle}
              placeholder="Ej. organizador / sede"
              onChange={(e) => setHeaderSubtitle(e.target.value)}
            />
          </div>
          {mode === "event" && (
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Logo (PNG o JPG)</label>
            <div className="flex items-center gap-3">
              {pdfLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pdfLogo} alt="logo" className="h-12 w-auto rounded border border-slate-200" />
              ) : (
                <span className="text-xs text-slate-400">Sin logo</span>
              )}
              <input type="file" accept="image/png,image/jpeg" onChange={onLogoFile} className="text-sm" />
              {pdfLogo && (
                <button type="button" onClick={() => setPdfLogo("")} className="text-xs font-semibold text-red-600 hover:underline">
                  Quitar
                </button>
              )}
            </div>
            {logoErr && <p className="mt-1 text-xs text-red-600">{logoErr}</p>}
          </div>
          )}
        </div>
      </section>

      {/* Heights / Sections / Days */}
      <section className={card}>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          <ListEditor title="Alturas" items={heights} onChange={setHeightsSynced} />
          <ListEditor title="Secciones" items={sections} onChange={setSectionsSynced} />
          <ListEditor title="Días" hint="Ej. Viernes, Sábado, Domingo" items={days} onChange={setDays} />
        </div>
      </section>

      {/* Height -> Section rules */}
      <section className={card}>
        <h3 className={h2}>Secciones por altura</h3>
        <p className="mb-3 text-xs text-slate-500">
          Marque las secciones válidas para cada altura. Si no marca ninguna, la prueba no se ofrece (no se corre ningún día).
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-slate-900">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3">Altura</th>
                {sections.map((s) => {
                  const allChecked = heights.length > 0 && heights.every((h) => (sectionsByHeight[h] ?? []).includes(s));
                  return (
                    <th key={s} className="py-2 pr-3 align-bottom">
                      <div>{s}</div>
                      <label className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[10px] font-normal normal-case text-slate-500">
                        <input
                          type="checkbox"
                          className="accent-blue-600"
                          checked={allChecked}
                          onChange={(e) => setSectionForAll(s, e.target.checked)}
                        />
                        Todos
                      </label>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {heights.map((h) => {
                const allowed = sectionsByHeight[h];
                return (
                  <tr key={h} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-medium">{h}</td>
                    {isMixed(h) ? (
                      <td colSpan={sections.length} className="py-2 pr-3 text-xs text-slate-500 dark:text-slate-400">
                        Prueba mixta: {mixedNamesOf(h).join(" · ")}
                      </td>
                    ) : sections.map((s) => {
                      const checked = !allowed || allowed.length === 0 ? false : allowed.includes(s);
                      return (
                        <td key={s} className="py-2 pr-3">
                          <input
                            type="checkbox"
                            className="accent-blue-600"
                            checked={checked}
                            onChange={() => toggleHeightSection(h, s)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card + " dark:border-slate-700 dark:bg-slate-900"}>
        <h3 className={h2 + " dark:text-white"}>Pruebas mixtas</h3>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Una prueba mixta tiene sus propias opciones de inscripción (p. ej. 1.20m y 1.30m) en lugar de las secciones. Se juzga junta: la lista de salida corre cada opción en el orden indicado, cada una con su propia velocidad, y la clasificación, premiación y puntos son generales.
        </p>
        <div className="space-y-3">
          {heights.map((h) => {
            const list = mixedClasses[h];
            return (
              <div key={h} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                  <input type="checkbox" className="accent-blue-600" checked={!!list} onChange={(e) => toggleMixed(h, e.target.checked)} />
                  {h}
                  {list && !isMixed(h) && <span className="text-xs font-normal text-rose-600 dark:text-rose-400">Necesita al menos 2 opciones con nombre</span>}
                </label>
                {list && (
                  <div className="mt-2 space-y-2">
                    {list.map((m, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
                        <span className="w-6 text-right font-semibold">{i + 1}.</span>
                        <input
                          value={m.section}
                          placeholder="p. ej. 1.20m"
                          onChange={(e) => updateMixed(h, i, { section: e.target.value })}
                          className={input + " w-28 dark:border-slate-600 dark:bg-slate-800 dark:text-white"}
                        />
                        <label className="flex items-center gap-2">
                          Velocidad (m/min)
                          <input
                            type="number"
                            min={0}
                            value={m.speed}
                            onChange={(e) => updateMixed(h, i, { speed: Number(e.target.value) || 0 })}
                            className={input + " w-24 dark:border-slate-600 dark:bg-slate-800 dark:text-white"}
                          />
                        </label>
                        {i > 0 && (
                          <button type="button" onClick={() => moveMixed(h, i)} className="rounded border border-slate-300 px-2 py-0.5 text-xs dark:border-slate-600">
                            ↑ Correr antes
                          </button>
                        )}
                        {list.length > 2 && (
                          <button type="button" onClick={() => removeMixedPart(h, i)} className="text-xs text-rose-600 hover:underline dark:text-rose-400">
                            Quitar
                          </button>
                        )}
                      </div>
                    ))}
                    <button type="button" onClick={() => addMixedPart(h)} className="text-xs text-blue-600 hover:underline dark:text-blue-400">
                      + Agregar opción
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-day section override */}
      {days.length > 1 && (
        <section className={card}>
          <h3 className={h2}>Secciones por día (opcional)</h3>
          <p className="mb-3 text-xs text-slate-500">
            Personalice las secciones de una altura para un día específico. Si no marca &quot;Personalizar&quot;, ese día usa las &quot;Secciones por altura&quot; de arriba.
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setEditDay(d)}
                className={"rounded-full px-3 py-1 text-sm font-semibold " + (d === editDay ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700")}
              >
                {d}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-slate-900">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Altura</th>
                  <th className="py-2 pr-3">Activa</th>
                  <th className="py-2 pr-3">Personalizar</th>
                  {sections.map((s) => {
                    const activeHeights = heights.filter((h) => isActiveDay(editDay, h));
                    const allChecked = activeHeights.length > 0 && activeHeights.every((h) => sectionsForHeightDayLocal(editDay, h).includes(s));
                    return (
                      <th key={s} className="py-2 pr-3 align-bottom">
                        <div>{s}</div>
                        <label className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[10px] font-normal normal-case text-slate-500">
                          <input type="checkbox" className="accent-blue-600" checked={allChecked} onChange={(e) => setDaySectionForAll(editDay, s, e.target.checked)} />
                          Todos
                        </label>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {heights.map((h) => {
                  const active = isActiveDay(editDay, h);
                  const ov = isDayOverridden(editDay, h);
                  const general = sectionsByHeight[h]?.length ? sectionsByHeight[h] : sections;
                  const cur = sectionsByHeightDay[editDay]?.[h] ?? [];
                  return (
                    <tr key={h} className={"border-b border-slate-100 " + (active ? "" : "bg-slate-50 text-slate-400")}>
                      <td className="py-2 pr-3 font-medium">{h}</td>
                      <td className="py-2 pr-3">
                        <input
                          type="checkbox"
                          className="accent-emerald-600"
                          checked={active}
                          onChange={(e) => toggleActiveDay(editDay, h, e.target.checked)}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        {active ? (
                          <input
                            type="checkbox"
                            className="accent-blue-600"
                            checked={ov}
                            onChange={(e) => toggleDayOverride(editDay, h, e.target.checked)}
                          />
                        ) : (
                          <span className="text-[11px]">No se corre</span>
                        )}
                      </td>
                      {isMixed(h) ? (
                        <td colSpan={sections.length} className="py-2 pr-3 text-[11px] text-slate-400">
                          {active ? `Prueba mixta: ${mixedNamesOf(h).join(" · ")}` : "—"}
                        </td>
                      ) : sections.map((s) => (
                        <td key={s} className="py-2 pr-3">
                          {!active ? (
                            <span className="text-[11px] text-slate-300">—</span>
                          ) : ov ? (
                            <input
                              type="checkbox"
                              className="accent-blue-600"
                              checked={cur.includes(s)}
                              onChange={() => toggleDaySection(editDay, h, s)}
                            />
                          ) : (
                            <span className="text-[11px] text-slate-400">{general.includes(s) ? "✓" : "·"}</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Per-day class order */}
      <section className={card}>
        <h3 className={h2}>Orden de pruebas por día</h3>
        <p className="mb-3 text-xs text-slate-500">
          Arrastre (o use ↑↓) para fijar el orden en que corren las pruebas cada día. Es el orden predeterminado para impresión y resultados (puede ajustarse al cerrar el día).
        </p>
        {days.length > 1 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {days.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setOrderDay(d)}
                className={"rounded-full px-3 py-1 text-sm font-semibold " + (d === orderDay ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700")}
              >
                {d}
              </button>
            ))}
          </div>
        )}
        <ul className="space-y-1">
          {orderForDay(orderDay).map((h, i) => {
            const inactive = !isActiveDay(orderDay, h);
            return (
              <li
                key={h}
                draggable
                onDragStart={() => setOrderDragIdx(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); dropOrder(orderDay, i); }}
                className={"flex items-center gap-3 rounded-lg border px-3 py-1.5 text-sm " + (orderDragIdx === i ? "border-blue-400 bg-blue-50" : "border-slate-200") + (inactive ? " opacity-50" : "")}
              >
                <span className="cursor-grab select-none text-slate-400" aria-hidden>⠿</span>
                <span className="w-5 text-right text-slate-400">{i + 1}</span>
                <span className="flex-1 font-semibold text-slate-900">
                  {h}
                  {inactive && <span className="ml-2 text-[11px] font-normal text-slate-400">(no se corre este día)</span>}
                </span>
                <button type="button" onClick={() => moveOrder(orderDay, i, -1)} disabled={i === 0} className="rounded border border-slate-300 px-1.5 text-xs disabled:opacity-30">↑</button>
                <button type="button" onClick={() => moveOrder(orderDay, i, 1)} disabled={i === orderForDay(orderDay).length - 1} className="rounded border border-slate-300 px-1.5 text-xs disabled:opacity-30">↓</button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Optional fields */}
      <section className={card}>
        <h3 className={h2}>Campos opcionales</h3>
        <div className="mt-3 flex flex-wrap gap-5">
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              className="accent-emerald-600"
              checked={fields.circuit}
              onChange={(e) => setFields({ ...fields, circuit: e.target.checked })}
            />
            Inscrito en el circuito
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              className="accent-emerald-600"
              checked={fields.nomination}
              onChange={(e) => setFields({ ...fields, nomination: e.target.checked })}
            />
            Nominación
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              className="accent-emerald-600"
              checked={fields.discount}
              onChange={(e) => setFields({ ...fields, discount: e.target.checked })}
            />
            Aplica descuento
          </label>
        </div>
      </section>

      {/* Billing */}
      <section className={card}>
        <h3 className={h2}>Costos e inscripción</h3>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Cuota de inscripción por defecto (MXN)</label>
            <input
              type="number"
              className={input + " w-full"}
              value={entryFeeDefault}
              onChange={(e) => setEntryFeeDefault(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">Se cobra por cada vez que el jinete entra a pista (por día/prueba).</p>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Cuota de nominación (MXN)</label>
            <input
              type="number"
              className={input + " w-full"}
              value={nominationFee}
              onChange={(e) => setNominationFee(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">Una vez por jinete por evento. Los miembros del circuito están exentos.</p>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center gap-3">
            <h4 className="text-sm font-semibold text-slate-700">Precio por clase (opcional)</h4>
            <button type="button" onClick={copyFeeToAll} className="rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100">
              Copiar cuota por defecto a todas
            </button>
          </div>
          <p className="mb-2 text-xs text-slate-500">Déjelo en blanco para usar la cuota por defecto.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {heights.map((h) => (
              <label key={h} className="flex items-center gap-2 text-sm text-slate-700">
                <span className="w-16 shrink-0">{h}</span>
                <input
                  type="number"
                  placeholder={entryFeeDefault}
                  className={input + " w-full"}
                  value={priceByHeight[h] ?? ""}
                  onChange={(e) => setPriceByHeight((prev) => ({ ...prev, [h]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Precios especiales (opcional)</h4>
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
            Precio fijo reemplaza el precio de la clase; recargo se suma. Un extemporáneo aplica su regla después de la de Training/FC.
          </p>
          <div className="space-y-2">
            {[...extempSections.map((sec) => ({ key: sec, label: sec, rule: sectionFeeRules[sec] ?? { mode: "same" as const, value: 0 } })), { key: "__extemp", label: "Extemporáneo", rule: extempFeeRule }].map(({ key, label, rule }) => {
              const setRule = (next: FeeRule) =>
                key === "__extemp" ? setExtempFeeRule(next) : setSectionFeeRules((prev) => ({ ...prev, [key]: next }));
              return (
                <div key={key} className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <span className="w-28 shrink-0 font-medium">{label}</span>
                  <select
                    value={rule.mode}
                    onChange={(e) => setRule({ ...rule, mode: e.target.value as FeeRule["mode"] })}
                    className={input + " dark:border-slate-600 dark:bg-slate-800 dark:text-white"}
                  >
                    <option value="same">Precio de la clase</option>
                    <option value="fixed">Precio fijo</option>
                    <option value="surcharge">Recargo (+)</option>
                  </select>
                  {rule.mode !== "same" && (
                    <input
                      type="number"
                      min={0}
                      value={rule.value}
                      onChange={(e) => setRule({ ...rule, value: Number(e.target.value) || 0 })}
                      className={input + " w-28 dark:border-slate-600 dark:bg-slate-800 dark:text-white"}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4">
          <h4 className="text-sm font-semibold text-slate-700">¿Cómo se cobra la nominación?</h4>
          <p className="mb-2 text-xs text-slate-500">
            Por jinete: una nominación por jinete sin importar cuántos caballos monte. Por binomio: una nominación por
            cada combinación jinete–caballo (p. ej. Jaime Vázquez & Balou y Jaime Vázquez & Loretto = 2).
          </p>
          <select value={nominationBasis} onChange={(e) => setNominationBasis(e.target.value as "rider" | "pair")} className={input + " w-full max-w-xs"}>
            <option value="rider">Por jinete</option>
            <option value="pair">Por binomio (jinete + caballo)</option>
          </select>
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              className="accent-emerald-600"
              checked={nominationMandatory}
              onChange={(e) => setNominationMandatory(e.target.checked)}
            />
            Nominación obligatoria (todos pagan)
          </label>
          <p className="mt-1 text-xs text-slate-500">
            Si se activa, se cobra nominación a todos los jinetes sin importar la casilla &quot;Nominación&quot; (las exenciones y el descuento siguen aplicando). Puede ocultar la casilla en &quot;Campos opcionales&quot;.
          </p>
        </div>

        <div className="mt-4">
          <h4 className="text-sm font-semibold text-slate-700">Exenciones de nominación</h4>
          <p className="mb-2 text-xs text-slate-500">
            Un jinete queda exento si compite en cualquiera de estas alturas o secciones (además de los miembros del circuito).
          </p>
          <div className="flex flex-wrap gap-2">
            {[...heights, ...sections].map((key) => {
              const on = nominationExempt.includes(key);
              return (
                <label
                  key={key}
                  className={
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm " +
                    (on ? "border-amber-500 bg-amber-50 text-amber-800" : "border-slate-300 bg-white text-slate-600")
                  }
                >
                  <input type="checkbox" className="accent-amber-600" checked={on} onChange={() => toggleExempt(key)} />
                  {key}
                </label>
              );
            })}
          </div>
        </div>

        {/* Exceptions: an exempt SECTION still pays at these heights */}
        {sections.filter((s) => nominationExempt.includes(s)).length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
            <h4 className="text-sm font-semibold text-slate-700">Excepciones por altura</h4>
            <p className="mb-2 text-xs text-slate-500">
              Para una sección exenta, marca las alturas donde SÍ se cobra nominación (p. ej. “Libre” exenta salvo en
              1.10m y 1.20m).
            </p>
            <div className="space-y-3">
              {sections.filter((s) => nominationExempt.includes(s)).map((s) => (
                <div key={s}>
                  <div className="mb-1 text-sm font-semibold text-slate-800">{s} — paga en:</div>
                  <div className="flex flex-wrap gap-2">
                    {heights.map((h) => {
                      const on = (nominationExemptExcept[s] ?? []).includes(h);
                      return (
                        <label
                          key={h}
                          className={
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs " +
                            (on ? "border-rose-500 bg-rose-50 text-rose-700" : "border-slate-300 bg-white text-slate-600")
                          }
                        >
                          <input type="checkbox" className="accent-rose-600" checked={on} onChange={() => toggleExcept(s, h)} />
                          {h}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Cancelaciones</label>
            <select
              value={cancelMode}
              onChange={(e) => setCancelMode(e.target.value as "credit" | "fee" | "no_refund")}
              className={input + " w-full"}
            >
              <option value="credit">Crédito total (sin cargo)</option>
              <option value="fee">Cargo fijo por inicio cancelado</option>
              <option value="no_refund">Sin reembolso (cobra completo)</option>
            </select>
          </div>
          {cancelMode === "fee" && (
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-slate-700">Cargo por cancelación (MXN)</label>
              <input type="number" className={input + " w-full"} value={cancelFee} onChange={(e) => setCancelFee(e.target.value)} />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">Descuento</label>
            <select value={discountMode} onChange={(e) => setDiscountMode(e.target.value as "percent" | "flat")} className={input + " w-full"}>
              <option value="percent">Porcentaje (%) sobre cuotas</option>
              <option value="flat">Monto fijo (MXN) por salida</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-slate-700">{discountMode === "percent" ? "Porcentaje (%)" : "Monto por salida (MXN)"}</label>
            <input type="number" className={input + " w-full"} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="accent-blue-600" checked={discountWaives} onChange={(e) => setDiscountWaives(e.target.checked)} />
              El descuento también exime la nominación
            </label>
          </div>
        </div>

        <div className="mt-4 max-w-xs">
          <ListEditor
            title="Secciones extemporáneas (solo admin)"
            hint="Ej. Training, FC — para altas tardías"
            items={extempSections}
            onChange={setExtempSections}
          />
        </div>
      </section>

      {/* Standings / championship points */}
      <section className={card}>
        <h3 className={h2}>Premiación / Puntos</h3>
        <p className="mb-4 text-xs text-slate-500">
          Cómo este evento otorga puntos. <b>Heredar</b> usa la configuración de la serie; <b>Desactivar</b> = show
          independiente sin puntos.
        </p>

        {/* Mini-serie */}
        <div className="mb-4">
          <h4 className="text-sm font-semibold text-slate-700">Mini-serie (premiación del concurso)</h4>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <select value={miniMode} onChange={(e) => setMiniMode(e.target.value as ScopeMode)} className={input}>
              <option value="inherit">Heredar de la serie</option>
              <option value="on">Activar</option>
              <option value="off">Desactivar (sin puntos)</option>
            </select>
            {miniMode === "on" && (
              <>
                <select value={miniBasis} onChange={(e) => setMiniBasis(e.target.value as "class" | "registered")} className={input}>
                  <option value="class">Por clase (todos)</option>
                  <option value="registered">Registrados (re-ranqueo)</option>
                </select>
                <select value={miniElig} onChange={(e) => setMiniElig(e.target.value as "all" | "circuit")} className={input}>
                  <option value="all">Puntúan todos</option>
                  <option value="circuit">Solo inscritos al circuito</option>
                </select>
                <select value={miniCap} onChange={(e) => setMiniCap(e.target.value as "first_class" | "none")} className={input}>
                  <option value="none">Sin tope por día</option>
                  <option value="first_class">Tope: 1ª prueba del día</option>
                </select>
                <div className="flex w-full flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">Días que cuentan:</span>
                  {days.map((d) => {
                    const on = miniDays.includes(d);
                    return (
                      <label key={d} className={"inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold " + (on ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-600")}>
                        <input type="checkbox" className="accent-indigo-600" checked={on} onChange={() => toggleSeriesDay("mini", d)} />
                        {d}
                      </label>
                    );
                  })}
                  {miniDays.filter((d) => days.includes(d)).length === 0 && (
                    <span className="text-[11px] text-slate-400">(ninguno marcado = cuentan todos los días)</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Campeonato / temporada */}
        <div className="mb-4">
          <h4 className="text-sm font-semibold text-slate-700">Campeonato (temporada)</h4>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <select value={seasonMode} onChange={(e) => setSeasonMode(e.target.value as ScopeMode)} className={input}>
              <option value="inherit">Heredar de la serie</option>
              <option value="on">Activar</option>
              <option value="off">Desactivar (sin puntos)</option>
            </select>
            {seasonMode === "on" && (
              <>
                <select value={seasonBasis} onChange={(e) => setSeasonBasis(e.target.value as "class" | "registered")} className={input}>
                  <option value="class">Por clase (todos)</option>
                  <option value="registered">Registrados (re-ranqueo)</option>
                </select>
                <select value={seasonElig} onChange={(e) => setSeasonElig(e.target.value as "all" | "circuit")} className={input}>
                  <option value="all">Puntúan todos</option>
                  <option value="circuit">Solo inscritos al circuito</option>
                </select>
                <select value={seasonCap} onChange={(e) => setSeasonCap(e.target.value as "first_class" | "none")} className={input}>
                  <option value="none">Sin tope por día</option>
                  <option value="first_class">Tope: 1ª prueba del día</option>
                </select>
                <div className="flex w-full flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">Días que cuentan:</span>
                  {days.map((d) => {
                    const on = seasonDays.includes(d);
                    return (
                      <label key={d} className={"inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold " + (on ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-600")}>
                        <input type="checkbox" className="accent-indigo-600" checked={on} onChange={() => toggleSeriesDay("season", d)} />
                        {d}
                      </label>
                    );
                  })}
                  {seasonDays.filter((d) => days.includes(d)).length === 0 && (
                    <span className="text-[11px] text-slate-400">(ninguno marcado = cuentan todos los días)</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Rider-scored heights */}
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" className="accent-blue-600" checked={riderOverride} onChange={(e) => setRiderOverride(e.target.checked)} />
            Personalizar alturas con puntos por jinete (sección Abierta)
          </label>
          {riderOverride ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {heights.map((h) => {
                const on = riderHeights.includes(h);
                return (
                  <label
                    key={h}
                    className={
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm " +
                      (on ? "border-amber-500 bg-amber-50 text-amber-800" : "border-slate-300 bg-white text-slate-600")
                    }
                  >
                    <input type="checkbox" className="accent-amber-600" checked={on} onChange={() => toggleRiderHeight(h)} />
                    {h}
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Si no se personaliza, se heredan las alturas de la serie (CESQROO: 40/60/75).</p>
          )}
        </div>

        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-700">
          <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Secciones que puntúan por altura</h4>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Marca qué secciones otorgan puntos de campeonato en cada altura. Por defecto puntúan Abierta y Especial en
            todas las alturas, y Libre solo en 1.20m y 1.30m.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-white px-3 py-2 text-left font-semibold text-slate-500 dark:bg-slate-900 dark:text-slate-400">
                    Altura
                  </th>
                  {sections.map((s) => (
                    <th key={s} className="px-3 py-2 text-center font-semibold text-slate-500 dark:text-slate-400">
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {heights.map((h) => (
                  <tr key={h} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="sticky left-0 bg-white px-3 py-2 font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      {h}
                    </td>
                    {isMixed(h) ? (
                      <td colSpan={sections.length} className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-indigo-600"
                            checked={(pointsSections[h] ?? []).length > 0}
                            onChange={(e) => setPointsSections((prev) => ({ ...prev, [h]: e.target.checked ? mixedNamesOf(h) : [] }))}
                          />
                          Campeonato general ({mixedNamesOf(h).join(" · ")})
                        </label>
                      </td>
                    ) : sections.map((s) => {
                      const on = (pointsSections[h] ?? []).includes(s);
                      return (
                        <td key={s} className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-indigo-600"
                            checked={on}
                            onChange={() => togglePointsSection(h, s)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {saving ? "Guardando…" : mode === "series" ? "Guardar valores del circuito" : "Guardar configuración"}
        </button>
      </div>
    </div>
  );
}
