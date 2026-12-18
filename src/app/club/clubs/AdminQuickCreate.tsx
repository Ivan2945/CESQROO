"use client";

import React, { useEffect, useState } from "react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/types/actions";
import { Notice, card, input, label, primary } from "../ui";

type Club = { id: string; name: string; slug: string | null };
type Panel = "club" | "rider" | "horse" | "test";

type Props = {
  clubs: Club[];
  createClubAction: (prevState: ActionResult<Club>, formData: FormData) => Promise<ActionResult<Club>>;
  createRiderAction: (prevState: ActionResult<void>, formData: FormData) => Promise<ActionResult<void>>;
  createHorseAction: (prevState: ActionResult<void>, formData: FormData) => Promise<ActionResult<void>>;
  createHorseTestAction: (prevState: ActionResult<void>, formData: FormData) => Promise<ActionResult<void>>;
};

const PANELS: { key: Panel; text: string }[] = [
  { key: "club", text: "+ Club" },
  { key: "rider", text: "+ Jinete" },
  { key: "horse", text: "+ Caballo" },
  { key: "test", text: "+ Coggins" },
];

function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={primary}>
      {pending ? "Guardando…" : children}
    </button>
  );
}

function Message({ state }: { state: ActionResult<unknown> }) {
  if (!state) return null;
  return <Notice ok={!!state.ok}>{state.message ?? (state.ok ? "Guardado." : "Algo salió mal.")}</Notice>;
}

function F({ l, children, wide }: { l: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={label + (wide ? " sm:col-span-2" : "")}>
      <span>{l}</span>
      {children}
    </label>
  );
}

function ClubSelect({ clubs, value, onChange }: { clubs: Club[]; value?: string; onChange?: (v: string) => void }) {
  const controlled = value !== undefined;
  return (
    <F l="Club" wide>
      <select
        name="club_id"
        required
        className={input}
        {...(controlled ? { value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange?.(e.target.value) } : { defaultValue: "" })}
      >
        <option value="" disabled>
          Seleccione club…
        </option>
        {clubs.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </F>
  );
}

export default function AdminQuickCreate({ clubs, createClubAction, createRiderAction, createHorseAction, createHorseTestAction }: Props) {
  const [open, setOpen] = useState<Panel | null>(null);
  const [testClubId, setTestClubId] = useState<string>("");
  const [horses, setHorses] = useState<Array<{ id: string; name: string | null }>>([]);
  const [horsesLoading, setHorsesLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!testClubId) {
        setHorses([]);
        return;
      }
      setHorsesLoading(true);
      try {
        const res = await fetch(`/api/admin/horses?club_id=${encodeURIComponent(testClubId)}`);
        const json = (await res.json()) as { ok: boolean; horses?: Array<{ id: string; name: string | null }> };
        if (cancelled) return;
        setHorses(res.ok && json.ok ? json.horses ?? [] : []);
      } finally {
        if (!cancelled) setHorsesLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [testClubId]);

  const [clubState, clubFormAction] = useActionState<ActionResult<Club>, FormData>(createClubAction, null);
  const [riderState, riderFormAction] = useActionState<ActionResult<void>, FormData>(createRiderAction, null);
  const [horseState, horseFormAction] = useActionState<ActionResult<void>, FormData>(createHorseAction, null);
  const [testState, testFormAction] = useActionState<ActionResult<void>, FormData>(createHorseTestAction, null);

  const tab = (active: boolean) =>
    "rounded-lg px-3 py-1.5 text-sm font-semibold transition " +
    (active
      ? "bg-blue-600 text-white"
      : "border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800");

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-bold">Agregar</span>
        {PANELS.map((p) => (
          <button key={p.key} type="button" className={tab(open === p.key)} onClick={() => setOpen((prev) => (prev === p.key ? null : p.key))}>
            {p.text}
          </button>
        ))}
      </div>

      {open === "club" && (
        <form action={clubFormAction} className="mt-4 grid max-w-2xl gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-700">
          <F l="Nombre del club">
            <input name="name" required className={input} />
          </F>
          <F l="Slug (opcional)">
            <input name="slug" className={input} />
          </F>
          <div className="flex items-center gap-3 sm:col-span-2">
            <SubmitButton>Crear club</SubmitButton>
            <Message state={clubState} />
          </div>
        </form>
      )}

      {open === "rider" && (
        <form action={riderFormAction} className="mt-4 grid max-w-2xl gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-700">
          <ClubSelect clubs={clubs} />
          <F l="Nombre(s)">
            <input name="first_name" required className={input} />
          </F>
          <F l="Apellidos">
            <input name="last_name" required className={input} />
          </F>
          <F l="Correo">
            <input name="email" type="email" className={input} />
          </F>
          <F l="Teléfono">
            <input name="phone" type="tel" className={input} />
          </F>
          <F l="Notas" wide>
            <textarea name="notes" rows={3} className={input} />
          </F>
          <div className="flex items-center gap-3 sm:col-span-2">
            <SubmitButton>Crear jinete</SubmitButton>
            <Message state={riderState} />
          </div>
        </form>
      )}

      {open === "horse" && (
        <form action={horseFormAction} className="mt-4 grid max-w-2xl gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-700">
          <ClubSelect clubs={clubs} />
          <F l="Nombre" wide>
            <input name="name" required className={input} />
          </F>
          <F l="Sexo">
            <input name="sex" placeholder="Yegua / Caballo / Castrado" className={input} />
          </F>
          <F l="Año de nacimiento">
            <input name="birth_year" type="number" min={1900} max={new Date().getFullYear()} className={input} />
          </F>
          <F l="Microchip" wide>
            <input name="microchip" className={input} />
          </F>
          <F l="Notas" wide>
            <textarea name="notes" rows={3} className={input} />
          </F>
          <div className="flex items-center gap-3 sm:col-span-2">
            <SubmitButton>Crear caballo</SubmitButton>
            <Message state={horseState} />
          </div>
        </form>
      )}

      {open === "test" && (
        <form action={testFormAction} className="mt-4 grid max-w-2xl gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-700">
          <ClubSelect clubs={clubs} value={testClubId} onChange={setTestClubId} />
          <F l="Caballo" wide>
            <select name="horse_id" required defaultValue="" className={input} disabled={!testClubId}>
              <option value="" disabled>
                {testClubId ? (horsesLoading ? "Cargando caballos…" : "Seleccione caballo…") : "Primero seleccione club…"}
              </option>
              {horses.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name ?? h.id}
                </option>
              ))}
            </select>
          </F>
          <F l="Tipo de examen" wide>
            <input name="test_type" defaultValue="Mandatory 6-month test" className={input} />
          </F>
          <F l="Folio Coggins">
            <input name="reg_number" className={input} />
          </F>
          <F l="Fecha de resultado">
            <input name="test_date" type="date" required className={input} />
          </F>
          <p className="text-xs text-slate-500 sm:col-span-2 dark:text-slate-400">Los resultados vencen 180 días después de la fecha de resultado.</p>
          <div className="flex items-center gap-3 sm:col-span-2">
            <SubmitButton>Agregar Coggins</SubmitButton>
            <Message state={testState} />
          </div>
        </form>
      )}
    </section>
  );
}
