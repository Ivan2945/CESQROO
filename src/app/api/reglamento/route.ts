import { NextResponse, type NextRequest } from "next/server";
import { askRules, type ChatTurn } from "@/lib/rules/assistant";

export const runtime = "nodejs";
export const maxDuration = 60;

const hits = new Map<string, number[]>();
const PER_MINUTE = 6;
const PER_DAY = 60;

function limited(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 86_400_000);
  const lastMinute = list.filter((t) => now - t < 60_000).length;
  if (lastMinute >= PER_MINUTE || list.length >= PER_DAY) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < 86_400_000)) hits.delete(k);
  }
  return false;
}

export async function POST(req: NextRequest) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (limited(ip)) {
    return NextResponse.json({ error: "Demasiadas preguntas seguidas. Espera un momento e intenta de nuevo." }, { status: 429 });
  }
  let body: { messages?: ChatTurn[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const turns = (body.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-7)
    .map((m) => ({ role: m.role, content: m.content.slice(0, m.role === "user" ? 1000 : 3000) }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") {
    return NextResponse.json({ error: "Escribe una pregunta." }, { status: 400 });
  }
  try {
    const result = await askRules(turns);
    return NextResponse.json(result);
  } catch (e) {
    console.error("reglamento", e);
    return NextResponse.json({ error: "El asistente no está disponible en este momento. Intenta más tarde." }, { status: 500 });
  }
}
