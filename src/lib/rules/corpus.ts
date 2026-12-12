import coreData from "./data/core.json";
import feiData from "./data/fei.json";

export type RuleSource = "CESQROO" | "FEM" | "FEI";

export type RuleDoc = { id: string; source: RuleSource; title: string };

export type RuleChunk = { id: string; doc: string; label: string; page?: number; text: string };

export const DOCS: RuleDoc[] = coreData.docs as RuleDoc[];
export const CORE_CHUNKS: RuleChunk[] = coreData.chunks as RuleChunk[];
export const FEI_CHUNKS: RuleChunk[] = feiData.chunks as RuleChunk[];

const docById = new Map(DOCS.map((d) => [d.id, d]));
const chunkById = new Map([...CORE_CHUNKS, ...FEI_CHUNKS].map((c) => [c.id, c]));

export function getDoc(id: string) {
  return docById.get(id);
}

export function getChunk(id: string) {
  return chunkById.get(id);
}

export function renderChunk(c: RuleChunk) {
  const d = docById.get(c.doc);
  return `<fragmento id="${c.id}" fuente="${d?.source}" documento="${d?.title}" ubicacion="${c.label}">\n${c.text}\n</fragmento>`;
}

export function normalizeText(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();
}

export function quoteFoundIn(quote: string, chunk: RuleChunk) {
  const q = normalizeText(quote.replace(/\.\.\.|…/g, " "));
  if (q.length < 8) return false;
  const hay = normalizeText(chunk.text);
  if (hay.includes(q)) return true;
  const pieces = quote.split(/\.\.\.|…|\[\.\.\.\]/).map(normalizeText).filter((p) => p.length >= 8);
  return pieces.length > 1 && pieces.every((p) => hay.includes(p));
}
