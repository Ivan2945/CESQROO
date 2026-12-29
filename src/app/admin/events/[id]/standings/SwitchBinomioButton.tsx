"use client";

import { switchToBinomioAction } from "./actions";

export default function SwitchBinomioButton({ seriesId, riderId, eventId }: { seriesId: string; riderId: string; eventId?: string }) {
  return (
    <form
      action={switchToBinomioAction}
      onSubmit={(e) => {
        if (!confirm("¿Cambiar este jinete a puntos por binomio? Desde hoy cada caballo suma por separado y no se puede regresar a jinete en esta temporada.")) e.preventDefault();
      }}
    >
      <input type="hidden" name="series_id" value={seriesId} />
      <input type="hidden" name="rider_id" value={riderId} />
      <input type="hidden" name="event_id" value={eventId ?? ""} />
      <button className="rounded-md border border-slate-300 px-2 py-0.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800">
        Jinete · cambiar a binomio
      </button>
    </form>
  );
}
