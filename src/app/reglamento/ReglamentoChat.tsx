"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { matchFaq, type FaqEntry } from "@/lib/rules/faq";

type Citation = { chunkId: string; source: "CESQROO" | "FEM" | "FEI"; document: string; location: string; quote: string };

type Msg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; status: "faq" | "answered" | "partial" | "not_covered" | "search_only"; citations: Citation[] }
  | { role: "error"; content: string };

const EXAMPLES = [
  "¿Cuánto cuesta la inscripción anual al CESQROO?",
  "¿Puedo sumar puntos en dos categorías con el mismo caballo?",
  "¿Cuántas desobediencias eliminan a un binomio?",
  "¿Qué requisitos debe cumplir un club para ser sede?",
];

const SOURCE_STYLE: Record<Citation["source"], string> = {
  CESQROO: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  FEM: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  FEI: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
};

export default function ReglamentoChat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // FAQ questions that match what is being typed (searched in the browser, no server call)
  const suggestions = useMemo(
    () =>
      input.trim().length >= 3
        ? matchFaq(input, 4, true)
            .filter((m) => m.coverage >= 0.34)
            .map((m) => m.entry)
        : [],
    [input],
  );

  function answerFromFaq(e: FaqEntry) {
    if (loading) return;
    setInput("");
    setMessages((m) => [
      ...m,
      { role: "user", content: e.q },
      {
        role: "assistant",
        content: e.a,
        status: "faq",
        citations: [{ chunkId: e.id, source: "CESQROO", document: e.source, location: "Preguntas frecuentes", quote: "" }],
      },
    ]);
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || loading) return;
    const next: Msg[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const history = next
        .filter((m): m is Exclude<Msg, { role: "error" }> => m.role !== "error")
        .map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch("/api/reglamento", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history }),
      });
      let data: { error?: string; answer?: string; status?: string; citations?: Citation[] };
      try {
        data = await res.json();
      } catch {
        throw new Error("El asistente tardó demasiado en responder. Intenta de nuevo en un momento.");
      }
      if (!res.ok) throw new Error(data.error || "El asistente no está disponible en este momento. Intenta más tarde.");
      setMessages((m) => [
        ...m,
        { role: "assistant", content: data.answer ?? "", status: (data.status ?? "answered") as Extract<Msg, { role: "assistant" }>["status"], citations: data.citations ?? [] },
      ]);
    } catch (e) {
      setMessages((m) => [...m, { role: "error", content: e instanceof Error ? e.message : "Error" }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-4">
      {messages.length === 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {EXAMPLES.map((e) => (
            <button
              key={e}
              onClick={() => send(e)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-600 dark:hover:bg-emerald-950/40"
            >
              {e}
            </button>
          ))}
        </div>
      )}

      {messages.map((m, i) =>
        m.role === "user" ? (
          <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600 px-4 py-2.5 text-white">
            {m.content}
          </div>
        ) : m.role === "error" ? (
          <div
            key={i}
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {m.content}
          </div>
        ) : (
          <div
            key={i}
            className="max-w-full rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-700 dark:bg-slate-900"
          >
            {m.status === "faq" && (
              <div className="mb-2 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                Pregunta frecuente
              </div>
            )}
            {m.status !== "answered" && m.status !== "faq" && (
              <div className="mb-2 inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {m.status === "partial" ? "Respuesta parcial" : m.status === "search_only" ? "Modo búsqueda (sin IA)" : "No cubierto en los reglamentos"}
              </div>
            )}
            <div className="whitespace-pre-wrap text-slate-900 dark:text-slate-100">{m.content}</div>
            {m.citations.length > 0 && (
              <div className="mt-3 flex flex-col gap-2">
                {m.citations.map((c, j) => (
                  <div
                    key={j}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded px-1.5 py-0.5 font-bold ${SOURCE_STYLE[c.source]}`}>{c.source}</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">{c.document}</span>
                      {c.location && <span className="text-slate-500 dark:text-slate-400">· {c.location}</span>}
                    </div>
                    {!c.quote ? null : m.status === "search_only" ? (
                      <div className="mt-1.5 max-h-60 overflow-y-auto whitespace-pre-line border-l-2 border-slate-300 pl-3 text-sm text-slate-600 dark:border-slate-600 dark:text-slate-300">
                        {c.quote}
                      </div>
                    ) : (
                      <blockquote className="mt-1.5 border-l-2 border-slate-300 pl-3 text-sm italic text-slate-600 dark:border-slate-600 dark:text-slate-300">
                        “{c.quote}”
                      </blockquote>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ),
      )}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          Consultando los reglamentos…
        </div>
      )}
      <div ref={endRef} />

      <div className="sticky bottom-0 bg-white/90 py-3 backdrop-blur dark:bg-slate-950/90">
      {suggestions.length > 0 && !loading && (
        <div className="mb-2 overflow-hidden rounded-lg border border-emerald-200 bg-white dark:border-emerald-900 dark:bg-slate-900">
          <div className="px-3 pt-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">Preguntas frecuentes</div>
          {suggestions.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => answerFromFaq(e)}
              className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 dark:text-slate-300 dark:hover:bg-emerald-950/40"
            >
              {e.q}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={2}
          maxLength={1000}
          placeholder="Escribe tu pregunta sobre el reglamento…"
          className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="rounded-lg bg-emerald-600 px-5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          Preguntar
        </button>
      </form>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Herramienta de referencia. Las respuestas son generadas con IA y pueden contener errores; verifica siempre en el reglamento
        oficial. La decisión final corresponde al Comité Directivo del CESQROO y a los oficiales del concurso.
      </p>
    </div>
  );
}
