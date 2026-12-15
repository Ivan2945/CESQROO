import { CORE_CHUNKS, FEI_CHUNKS, getDoc, normalizeText, type RuleChunk, type RuleSource } from "./corpus";

const STOP = new Set(
  (
    "a an and are as at be by for from has have if in into is it its may must no not of on or shall such that the their then there these this to was were which will with within without any all other than also been can each " +
    "el la los las un una unos unas de del al y o u en por para con sin que se su sus es son ser como mas pero lo le les me mi mis tu te si no ya este esta estos estas ese esa eso hay puede pueden debe deben cual cuales cuando donde quien qué cómo cuanto cuanta cuantos cuantas sobre entre hasta desde ante tiene tienen pasa"
  ).split(" "),
);

const GLOSSARY: [RegExp, string][] = [
  [/rehus|rehuy|rehúy/, "refusal"],
  [/desobedien/, "disobedience refusal run-out"],
  [/elimina/, "elimination eliminated"],
  [/descalific/, "disqualification"],
  [/caida|caer|cae\b/, "fall"],
  [/derrib|tira\b|tirar/, "knock down"],
  [/tiempo (acordado|concedido|permitido|optimo|ideal)/, "time allowed"],
  [/tiempo limite/, "time limit"],
  [/penaliza|falta|faltas/, "penalties faults"],
  [/fusta|latigo/, "whip"],
  [/espuela/, "spurs"],
  [/casco/, "protective headgear"],
  [/vestimenta|uniforme|ropa/, "dress"],
  [/edad|anos|años/, "age"],
  [/caballo|yegua|potro/, "horse"],
  [/jinete|amazona/, "athlete"],
  [/vacuna|influenza/, "vaccination equine influenza"],
  [/pasaporte/, "passport"],
  [/microchip/, "microchip identification"],
  [/embocadura|bocado|freno/, "bit bridle"],
  [/martingala/, "martingale"],
  [/venda|protector|botas/, "boots bandages"],
  [/dopaje|antidopaje|sustancia|medicament/, "prohibited substances medication"],
  [/jurado|juez/, "ground jury judge"],
  [/delegado tecnico/, "technical delegate"],
  [/steward|comisario/, "steward"],
  [/reconocimiento/, "course walk"],
  [/desempate/, "jump-off"],
  [/baremo/, "table"],
  [/cronometr/, "timing"],
  [/tarjeta amarilla|amonesta/, "yellow warning card"],
  [/sangre|sangrado/, "blood"],
  [/maltrato|abuso/, "abuse of horses"],
  [/veterinari/, "veterinarian veterinary"],
  [/inspeccion|revision/, "inspection"],
  [/combinacion/, "combination"],
  [/\bria\b|agua/, "water jump"],
  [/obstaculo/, "obstacle"],
  [/campana/, "bell"],
  [/saludo/, "salute"],
  [/premio|premiacion/, "prize giving"],
  [/protesta|apelacion|reclam/, "protest appeal"],
  [/pista de calentamiento|calentamiento/, "warm-up arena"],
  [/pista/, "arena course"],
  [/recorrido|ronda/, "round course"],
  [/orden de salida/, "starting order"],
  [/categoria|altura/, "category height"],
  [/inscripcion|entrada/, "entries"],
];

function stem(w: string) {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokens(s: string) {
  return normalizeText(s)
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

export function toEnglishTerms(query: string) {
  const n = normalizeText(query);
  return GLOSSARY.filter(([re]) => re.test(n))
    .map(([, en]) => en)
    .join(" ");
}

type Indexed = { chunk: RuleChunk; tf: Map<string, number>; len: number };
type Index = { docs: Indexed[]; df: Map<string, number>; avg: number };

function build(chunks: RuleChunk[]): Index {
  const df = new Map<string, number>();
  const docs = chunks.map((chunk) => {
    const lab = tokens(chunk.label);
    const toks = [...lab, ...lab, ...lab, ...tokens(chunk.text)];
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { chunk, tf, len: toks.length };
  });
  const avg = docs.reduce((s, d) => s + d.len, 0) / Math.max(docs.length, 1);
  return { docs, df, avg };
}

let feiIndex: Index | null = null;
let coreIndex: Index | null = null;

function rank(index: Index, query: string, filter?: (c: RuleChunk) => boolean) {
  const { docs, df, avg } = index;
  const n = docs.length;
  const q = [...new Set(tokens(query))];
  const arts = (query.match(/\b(\d{3,4})(?:\.\d+)*\b/g) ?? []).map((a) => a.split(".")[0]);
  return docs
    .filter((d) => !filter || filter(d.chunk))
    .map((d) => {
      let score = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const dfi = df.get(t) ?? 0;
        const idf = Math.log(1 + (n - dfi + 0.5) / (dfi + 0.5));
        score += (idf * f * 2.4) / (f + 1.4 * (0.25 + (0.75 * d.len) / avg));
      }
      for (const a of arts) if (d.chunk.label.startsWith(`Art. ${a}`)) score += 25;
      return { chunk: d.chunk, score };
    })
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score);
}

export function searchFei(query: string, limit = 6, docFilter?: string): RuleChunk[] {
  feiIndex ??= build(FEI_CHUNKS);
  return rank(feiIndex, query, docFilter ? (c) => c.doc === docFilter : undefined)
    .slice(0, limit)
    .map((s) => s.chunk);
}

export function excerpt(chunk: RuleChunk, query: string, size = 650) {
  const terms = new Set(tokens(`${query} ${toEnglishTerms(query)}`));
  const lines = chunk.text.split("\n");
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < lines.length; i++) {
    const window = lines.slice(i, i + 6).join(" ");
    const score = tokens(window).filter((t) => terms.has(t)).length;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  let text = "";
  for (let i = Math.max(0, best - 1); i < lines.length && text.length < size; i++) text += lines[i] + "\n";
  return text.replace(/[  ]{2,}/g, " ").trim();
}

function isToc(c: RuleChunk) {
  return (c.text.match(/\.{6,}/g) ?? []).length > 5;
}

export type SearchHit = { chunk: RuleChunk; source: RuleSource };

export function searchAll(query: string): SearchHit[] {
  coreIndex ??= build(CORE_CHUNKS);
  feiIndex ??= build(FEI_CHUNKS);
  const english = toEnglishTerms(query);
  const out: SearchHit[] = [];
  for (const source of ["CESQROO", "FEM"] as const) {
    for (const h of rank(coreIndex, query, (c) => getDoc(c.doc)?.source === source && !isToc(c)).slice(0, 2)) {
      out.push({ chunk: h.chunk, source });
    }
  }
  const feiQuery = `${query} ${english}`.trim();
  for (const h of rank(feiIndex, feiQuery).slice(0, english ? 2 : 1)) out.push({ chunk: h.chunk, source: "FEI" });
  return out;
}

/** Top chunks of one source (CESQROO or FEM from the core books, FEI with English terms added). */
export function searchSource(query: string, source: RuleSource, limit: number): RuleChunk[] {
  if (source === "FEI") {
    feiIndex ??= build(FEI_CHUNKS);
    return rank(feiIndex, `${query} ${toEnglishTerms(query)}`.trim())
      .slice(0, limit)
      .map((s) => s.chunk);
  }
  coreIndex ??= build(CORE_CHUNKS);
  return rank(coreIndex, query, (c) => getDoc(c.doc)?.source === source && !isToc(c))
    .slice(0, limit)
    .map((s) => s.chunk);
}
