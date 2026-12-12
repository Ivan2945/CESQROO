"use client";

import { useMemo, useState } from "react";

type Club = { id: string; name: string };
type Season = { id: string; label: string };
type Rider = { id: string; club_id: string; first_name: string | null; last_name: string | null; status?: string | null };

const field =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
const label = "grid gap-1 text-sm font-medium text-slate-700 dark:text-slate-300";

export default function PaymentFormClient(props: {
  clubs: Club[];
  riders: Rider[];
  seasons: Season[];
  seasonId: string | null;
  clubId: string | null;
  action: (fd: FormData) => void;
}) {
  const [clubId, setClubId] = useState(props.clubId ?? "");
  const [riderId, setRiderId] = useState("");

  const ridersForClub = useMemo(
    () =>
      props.riders
        .filter((r) => r.club_id === clubId)
        .sort((a, b) =>
          `${a.last_name ?? ""} ${a.first_name ?? ""}`.localeCompare(`${b.last_name ?? ""} ${b.first_name ?? ""}`, "es")
        ),
    [clubId, props.riders]
  );

  return (
    <form action={props.action} className="grid max-w-xl gap-3">
      <label className={label}>
        Temporada
        <select name="season_id" required defaultValue={props.seasonId ?? ""} className={field}>
          {props.seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      <label className={label}>
        Club
        <select
          name="club_id"
          required
          value={clubId}
          onChange={(e) => {
            setClubId(e.target.value);
            setRiderId("");
          }}
          className={field}
        >
          <option value="">Elegir club…</option>
          {props.clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <label className={label}>
        Jinete (opcional)
        <select
          name="payer_rider_id"
          value={riderId}
          onChange={(e) => setRiderId(e.target.value)}
          disabled={!clubId}
          className={field}
        >
          <option value="">{clubId ? "Sin jinete (pago de club)" : "Elegir club primero…"}</option>
          {ridersForClub.map((r) => (
            <option key={r.id} value={r.id}>
              {`${r.last_name ?? ""}${r.last_name ? ", " : ""}${r.first_name ?? ""}`.trim() || r.id}
              {r.status ? ` (${r.status})` : ""}
            </option>
          ))}
        </select>
      </label>

      <label className={label}>
        Monto (MXN)
        <input name="amount" inputMode="decimal" placeholder="800" required className={field} />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Fecha de pago
          <input name="paid_on" type="date" className={field} />
        </label>
        <label className={label}>
          Forma de pago
          <input name="method" placeholder="Transferencia / efectivo" className={field} />
        </label>
      </div>

      <label className={label}>
        Recibo / referencia
        <input name="reference" className={field} />
      </label>

      <label className={label}>
        Nota
        <textarea name="note" rows={2} className={field} />
      </label>

      <button type="submit" className="justify-self-start rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
        Guardar pago
      </button>
    </form>
  );
}
