import type { Metadata } from "next";
import ReglamentoChat from "./ReglamentoChat";

export const metadata: Metadata = {
  title: "Asistente de Reglamentos · CESQROO",
  description: "Preguntas sobre los reglamentos CESQROO, FEM y FEI",
};

export default function ReglamentoPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Asistente de Reglamentos</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Responde únicamente con base en los reglamentos 2026: CESQROO, luego FEM, luego FEI (en ese orden de prioridad), citando el
        artículo exacto.
      </p>
      <ReglamentoChat />
    </div>
  );
}
