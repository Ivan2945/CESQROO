"use client";

import { useActionState } from "react";
import { updateClubAction, type ClubUpdateState } from "../actions";
import { Notice, card, input, label, primary, sectionTitle } from "../../ui";

export type ClubInfo = {
  id: string;
  name: string;
  slug: string | null;
  short_name: string | null;
  representative: string | null;
  coach: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  notes: string | null;
  kind?: string | null;
};

function F({ l, children, wide }: { l: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={label + (wide ? " sm:col-span-2" : "")}>
      <span>{l}</span>
      {children}
    </label>
  );
}

export default function ClubForm({ club, isAdmin }: { club: ClubInfo; isAdmin: boolean }) {
  const [state, action, pending] = useActionState<ClubUpdateState, FormData>(updateClubAction.bind(null, club.id), null);

  return (
    <form action={action} className={card}>
      <h2 className={sectionTitle + " mb-4"}>Datos del club</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <F l="Nombre">
          <input name="name" defaultValue={club.name} required disabled={!isAdmin} className={input + " disabled:opacity-60"} />
        </F>
        <F l="Siglas / nombre corto">
          <input name="short_name" defaultValue={club.short_name ?? ""} className={input} />
        </F>
        {isAdmin ? (
          <>
            <F l="Tipo de club">
              <select name="kind" defaultValue={club.kind ?? "circuito"} className={input}>
                <option value="circuito">Circuito (registrado)</option>
                <option value="visitante">Visitante (otro estado / ocasional)</option>
              </select>
            </F>
            <F l="Slug">
              <input name="slug" defaultValue={club.slug ?? ""} className={input + " font-mono"} />
            </F>
          </>
        ) : null}
        <F l="Representante">
          <input name="representative" defaultValue={club.representative ?? ""} className={input} />
        </F>
        <F l="Entrenador(es)">
          <input name="coach" defaultValue={club.coach ?? ""} className={input} />
        </F>
        <F l="Teléfono">
          <input name="phone" type="tel" defaultValue={club.phone ?? ""} className={input} />
        </F>
        <F l="Correo">
          <input name="email" type="email" defaultValue={club.email ?? ""} className={input} />
        </F>
        <F l="Ciudad / municipio">
          <input name="city" defaultValue={club.city ?? ""} className={input} />
        </F>
        <F l="Estado">
          <input name="state" defaultValue={club.state ?? ""} className={input} />
        </F>
        <F l="Dirección" wide>
          <input name="address" defaultValue={club.address ?? ""} className={input} />
        </F>
        <F l="Notas" wide>
          <textarea name="notes" rows={3} defaultValue={club.notes ?? ""} className={input} />
        </F>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        {state ? <Notice ok={state.ok}>{state.message}</Notice> : null}
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </form>
  );
}
