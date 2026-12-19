"use client";

import type { RosterHorse } from "@/lib/types/events";

function fmt(iso: string | null | undefined) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function CogginsNotice({ horse, isNew, name }: { horse?: RosterHorse | null; isNew: boolean; name: string }) {
  let text: string | null = null;
  if (isNew && name.trim()) text = `Caballo nuevo: no tenemos Coggins registrado para “${name.trim()}”.`;
  else if (horse?.coggins === "none") text = `No tenemos Coggins registrado para ${horse.name}.`;
  else if (horse?.coggins === "expired") text = `El Coggins de ${horse.name} vence el ${fmt(horse.cogginsExpires)}, antes de que termine el show.`;
  else if (horse?.coggins === "positive") text = `El último Coggins registrado de ${horse.name} es POSITIVO.`;
  if (!text) return null;
  return (
    <p className="mt-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
      ⚠ {text} Puede inscribirse, pero deberá presentar un Coggins vigente; la inscripción quedará marcada para revisión.
    </p>
  );
}
