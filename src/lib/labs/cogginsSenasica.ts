export type ParsedCoggins = {
  name: string | null;
  chip: string | null;
  clave_interna: string | null;
  result: "NEGATIVO" | "POSITIVO" | null;
  sex: string | null;
  age: number | null;
  breed: string | null;
};

const MONTHS: Record<string, string> = {
  ENE: "01",
  FEB: "02",
  MAR: "03",
  ABR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AGO: "08",
  SEP: "09",
  SET: "09",
  OCT: "10",
  NOV: "11",
  DIC: "12",
};

function fold(s: string) {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

export function normalizeName(s: string | null | undefined) {
  return fold(s ?? "")
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ocrDigits(s: string) {
  return s.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/\D+/g, "");
}

function iso(year: string, month: string | null, day: string) {
  if (!month) return null;
  const d = day.padStart(2, "0");
  const m = month.padStart(2, "0");
  if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return null;
  return `${year}-${m}-${d}`;
}

function monthNumber(word: string) {
  return MONTHS[fold(word).slice(0, 3)] ?? null;
}

export function extractFechaResultadoYYYYMMDD(text: string): string | null {
  if (!text) return null;
  const label = /Fecha\s+de\s+resultado\s*[:;.]?\s*/i;
  const idx = text.search(label);
  if (idx < 0) return null;
  const tail = text.slice(idx).replace(label, "").slice(0, 60);

  const a = tail.match(/^([A-Za-zÁÉÍÓÚáéíóú]+)\.?\s+(\d{1,2})\s*[,.]?\s*(\d{4})/);
  if (a) return iso(a[3], monthNumber(a[1]), a[2]);

  const b = tail.match(/^(\d{1,2})\s+de\s+([A-Za-zÁÉÍÓÚáéíóú]+)\s+(?:de\s+|del\s+)?(\d{4})/i);
  if (b) return iso(b[3], monthNumber(b[2]), b[1]);

  const c = tail.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (c) return iso(c[3], c[2], c[1]);

  return null;
}

export function extractOrdenServicio(text: string): string | null {
  const m = (text || "").match(/Orden\s+de\s+Servicio\s*[:#.]?\s*(?:No\.?\s*)?([0-9OoIl\s]{4,14})/i);
  if (!m) return null;
  const d = ocrDigits(m[1]);
  return d.length >= 4 ? d : null;
}

function normResult(s: string | null): "NEGATIVO" | "POSITIVO" | null {
  if (!s) return null;
  const f = fold(s);
  if (/^N/.test(f)) return "NEGATIVO";
  if (/^P/.test(f)) return "POSITIVO";
  return null;
}

function normSex(s: string | null) {
  if (!s) return null;
  const f = fold(s);
  if (f.startsWith("HEMB") || f.startsWith("YEG")) return "Yegua";
  if (f.startsWith("CAST")) return "Castrado";
  if (f.startsWith("MACH") || f.startsWith("SEMEN") || f.startsWith("CABALLO")) return "Macho";
  return null;
}

const HEADER = /IDENTIFICACI[OÓ0]N\s*(?:\.\s*-|[:;])/gi;
const CLAVE = /Clave\s+Interna/gi;
const RESULT = /\b(N[E3]GAT[I1lÍí]V[O0A]|P[O0]SIT[I1lÍí]V[O0A])\b/i;

function lastIndexOf(re: RegExp, text: string, from: number, to: number) {
  let found = -1;
  const r = new RegExp(re.source, "gi");
  r.lastIndex = from;
  let m: RegExpExecArray | null;
  while ((m = r.exec(text)) && m.index < to) {
    found = m.index;
  }
  return found;
}

function firstIndexOf(re: RegExp, text: string) {
  const i = text.search(new RegExp(re.source, "i"));
  return i < 0 ? text.length : i;
}

export function parseSenasicaCoggins(text: string): ParsedCoggins[] {
  if (!text) return [];
  const anchors = Array.from(text.matchAll(HEADER));
  if (!anchors.length) return [];

  const out: ParsedCoggins[] = [];

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const start = a.index ?? 0;
    const bodyStart = start + a[0].length;
    const nextStart = i + 1 < anchors.length ? anchors[i + 1].index ?? text.length : text.length;
    const prevEnd = i > 0 ? (anchors[i - 1].index ?? 0) + anchors[i - 1][0].length : 0;

    const rawPost = text.slice(bodyStart, nextStart);
    const post = rawPost.slice(0, firstIndexOf(CLAVE, rawPost));

    const claveAt = lastIndexOf(CLAVE, text, prevEnd, start);
    const pre = claveAt >= 0 ? text.slice(claveAt, start) : text.slice(Math.max(prevEnd, start - 300), start);

    const isVariantA = /-\s*$/.test(a[0]);
    const firstLine = post.replace(/^\s+/, "").split(/\r?\n/)[0] ?? "";
    const namePart = (isVariantA ? firstLine.split(",")[0] : firstLine.split(/;|\b(?:MICRO)?CHIP\b/i)[0])
      .split(/\s\d{3}\s*-\s|An[aá]lisis|M[eé]todo|Clave\s+Interna/i)[0]
      .split(/[,;]?\s*\b(?:color|colou?r|pelaje|tubo|sexo|raza|edad|reg(?:istro)?\.?|n[uú]m(?:ero)?\.?)\s*[:.]/i)[0]
      .replace(/,\s*$/, "")
      .slice(0, 80);
    const name = namePart.replace(/[\s.,;:\-]+$/g, "").replace(/\s+/g, " ").trim() || null;

    let chip: string | null = null;
    const chipM = post.match(/(?:MICRO)?CHIP\s*[:;.]?\s*([0-9OoIl|][0-9OoIl|\s\-]{7,40})/i);
    if (chipM) {
      let d = "";
      for (const tok of chipM[1].trim().split(/[\s\-]+/)) {
        const t = ocrDigits(tok);
        if (!t || d.length + t.length > 16) break;
        d += t;
      }
      if (d.length >= 9) chip = d;
    }
    if (!chip && isVariantA) {
      const strict = post.match(/\b\d{15}\b/);
      if (strict) chip = strict[0];
    }

    let clave: string | null = null;
    const claveM = pre.match(/Clave\s+Interna\s*[:;.]?\s*([0-9OoIl|\s]{10,20})/i);
    if (claveM) {
      const d = ocrDigits(claveM[1]);
      if (d.length >= 10) clave = d.slice(0, 10);
    }

    const sexM = pre.match(/Sexo\s*[:;.]?\s*([A-Za-zÁÉÍÓÚáéíóú]+)/i);
    const ageM = pre.match(/Edad\s*[:;.]?\s*(\d{1,2})\b/i);
    const breedM = pre.match(/Raza\s*[:;.]?\s*([^\n]+)/i);
    const breed = breedM ? breedM[1].split(/\s{2,}|Especie/i)[0].trim() || null : null;

    const resM = post.match(RESULT);

    out.push({
      name,
      chip,
      clave_interna: clave,
      result: normResult(resM ? resM[1] : null),
      sex: normSex(sexM ? sexM[1] : null),
      age: ageM ? Number(ageM[1]) : null,
      breed,
    });
  }

  const all = Array.from(text.matchAll(new RegExp(RESULT.source, "gi"))).map((m) => normResult(m[1]));
  if (all.length === out.length && out.some((r) => !r.result) && !all.includes("POSITIVO")) {
    out.forEach((r, i) => (r.result = all[i]));
  }

  return out;
}
