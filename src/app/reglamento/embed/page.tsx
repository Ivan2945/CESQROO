import type { Metadata } from "next";
import ReglamentoChat from "../ReglamentoChat";

export const metadata: Metadata = {
  title: "Asistente de Reglamentos · CESQROO",
  robots: { index: false },
};

// Compact version shown inside the chat bubble on cesqroo.com (no app header).
export default function ReglamentoEmbedPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <style>{`body > header{display:none!important} body > main{padding:12px!important}`}</style>
      <p className="text-xs text-slate-600 dark:text-slate-300">
        Respuestas basadas solo en los reglamentos CESQROO, FEM y FEI, citando el artículo.
      </p>
      <ReglamentoChat />
    </div>
  );
}
