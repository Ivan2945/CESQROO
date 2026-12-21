import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { createHorseAction } from "../actions";
import { Field, PageHeader, card, input, page, primary } from "../../ui";

export default async function NewHorsePage() {
  const { supabase, profile, clubId } = await requireClubAdmin();

  const clubs =
    profile.role === "admin"
      ? (await supabase.from("clubs").select("id, name").is("archived_at", null).order("name", { ascending: true })).data ?? []
      : [];

  return (
    <div className={page}>
      <PageHeader title="Nuevo caballo" subtitle="Registra un caballo en el club." back={{ href: "/club/horses", label: "Caballos" }} />

      <form action={createHorseAction} className={card + " max-w-2xl"}>
        <div className="grid gap-4 sm:grid-cols-2">
          {profile.role === "admin" ? (
            <Field label="Club" className="sm:col-span-2">
              <select name="club_id" required defaultValue="" className={input}>
                <option value="" disabled>
                  Seleccione club…
                </option>
                {clubs.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name ?? c.id}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <input type="hidden" name="club_id" value={clubId ?? ""} />
          )}

          <Field label="Nombre" className="sm:col-span-2">
            <input name="name" required className={input} />
          </Field>
          <Field label="Sexo">
            <input name="sex" placeholder="Yegua / Caballo / Castrado" className={input} />
          </Field>
          <Field label="Año de nacimiento">
            <input name="birth_year" type="number" min={1980} max={2100} className={input} />
          </Field>
          <Field label="Microchip" className="sm:col-span-2">
            <input name="microchip" className={input} />
          </Field>
          <Field label="Notas" className="sm:col-span-2">
            <textarea name="notes" rows={3} className={input} />
          </Field>
        </div>

        <div className="mt-5 flex justify-end">
          <button type="submit" className={primary}>
            Crear caballo
          </button>
        </div>
      </form>
    </div>
  );
}
