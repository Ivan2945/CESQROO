import { paramsForSection } from "@/lib/scoring/portal";
import { parseFaultShorthand, hasFallMarker } from "@/lib/scoring/faults";

export type DetailColumn = { group: string; label: string };

export type DetailResult = {
  r1_faults: string | null;
  r1_time: number | null;
  r1_status: string | null;
  r2_faults: string | null;
  r2_time: number | null;
  r2_status: string | null;
};

const DASH = "—";
const RODE = new Set(["OK", "FC", "T"]);

const pair = (group: string): DetailColumn[] => [
  { group, label: "Faltas" },
  { group, label: "Tiempo" },
];

export function detailColumns(format: string): DetailColumn[] {
  switch (format) {
    case "participation":
    case "time_only":
      return [{ group: "", label: "Tiempo" }];
    case "table_a_jo":
      return [...pair("Ronda 1"), ...pair("Desempate")];
    case "two_phase":
      return [...pair("Fase 1"), ...pair("Fase 2")];
    case "two_phase_special":
      return [...pair("Fase 1"), ...pair("Fase 2"), { group: "Final", label: "Faltas" }];
    case "optimum_two_round":
      return [...pair("Ronda 1"), ...pair("Ronda 2"), { group: "Final", label: "Dif." }];
    case "optimum_window":
      return [...pair(""), { group: "", label: "Dif." }];
    case "table_c":
      return [{ group: "", label: "Derribos" }, { group: "", label: "Tiempo" }, { group: "", label: "T. final" }];
    default:
      return pair("");
  }
}

const effective = (time: number | null, faults: string | null) =>
  time == null ? null : Number(time) + (hasFallMarker(faults) ? 6 : 0);
const seconds = (t: number | null) => (t == null ? DASH : t.toFixed(2));
const over = (t: number | null, allowed: number) => (t != null && allowed > 0 && t > allowed ? Math.ceil(t - allowed) : 0);
const faultText = (jump: number, time: number) => (time > 0 ? `${jump + time} (${jump}+${time})` : String(jump));

export function detailCells(format: string, r: DetailResult, sectionParams: Record<string, number>): string[] {
  const columns = detailColumns(format);
  const status1 = r.r1_status || "OK";
  const status2 = r.r2_status || "OK";
  const t1 = effective(r.r1_time, r.r1_faults);
  if (format === "participation" || format === "time_only") return [status1 === "NP" ? DASH : seconds(t1)];
  if (!RODE.has(status1) || t1 == null) return columns.map(() => DASH);

  const p = (k: string) => Number(sectionParams[k]) || 0;
  const jump1 = parseFaultShorthand(r.r1_faults);
  const jump2 = parseFaultShorthand(r.r2_faults);
  const t2 = effective(r.r2_time, r.r2_faults);

  if (format === "table_c") {
    const fences = jump1 / 4;
    return [String(fences), seconds(t1), seconds(t1 + fences * (p("faultSeconds") || 4))];
  }
  if (format === "optimum_window") {
    const lower = p("lowerSec");
    const upper = p("upperSec");
    const pen = t1 < lower ? Math.ceil(lower - t1) : over(t1, upper);
    const diff = p("optimumSec") > 0 ? Math.abs(p("optimumSec") - t1) : null;
    return [faultText(jump1, pen), seconds(t1), seconds(diff)];
  }

  const jumpOff = format === "table_a_jo";
  const timed = format !== "optimum_two_round";
  const pen1 = timed ? over(t1, jumpOff || format === "table_a" ? p("taSec") : p("ta1Sec")) : 0;
  const pen2 = timed ? over(t2, jumpOff ? p("joTaSec") : p("ta2Sec")) : 0;
  const first = [faultText(jump1, pen1), seconds(t1)];
  if (columns.length === 2) return first;

  const second = status2 !== "OK" ? [status2, DASH] : t2 == null ? [DASH, DASH] : [faultText(jump2, pen2), seconds(t2)];
  if (format === "two_phase_special") {
    const total = status2 !== "OK" ? DASH : String(jump1 + pen1 + (t2 == null ? 0 : jump2 + pen2));
    return [...first, ...second, total];
  }
  if (format === "optimum_two_round") {
    return [...first, ...second, status2 !== "OK" || t2 == null ? DASH : seconds(Math.abs(t2 - t1))];
  }
  return [...first, ...second];
}

const ALLOWED: Record<string, [string, string][]> = {
  table_a: [["taSec", "Tiempo permitido"]],
  table_a_jo: [["taSec", "Tiempo permitido ronda 1"], ["joTaSec", "desempate"]],
  two_phase: [["ta1Sec", "Tiempo permitido fase 1"], ["ta2Sec", "fase 2"]],
  two_phase_special: [["ta1Sec", "Tiempo permitido fase 1"], ["ta2Sec", "fase 2"]],
};

export function allowedTimeNote(format: string, params: Record<string, number>, mixed: string[]): string | undefined {
  const parts = (ALLOWED[format] ?? []).flatMap(([key, label]) => {
    if (mixed.length >= 2) {
      const each = mixed.map((s) => [s, Number(paramsForSection(params, s)[key]) || 0] as const).filter(([, v]) => v > 0);
      return each.length ? [`${label}: ${each.map(([s, v]) => `${s} ${v} s`).join(" / ")}`] : [];
    }
    const v = Number(params[key]) || 0;
    return v > 0 ? [`${label}: ${v} s`] : [];
  });
  return parts.length ? parts.join(" · ") : undefined;
}
