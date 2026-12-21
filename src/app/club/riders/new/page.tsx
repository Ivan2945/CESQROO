import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { createRiderAction } from "../actions";
import { Field, PageHeader, card, input, page, primary } from "../../ui";

export default async function NewRiderPage() {
  const { supabase, profile, clubId } = await requireClubAdmin();

  const clubs =
    profile.role === "admin"
      ? (await supabase.from("clubs").select("id, name").is("archived_at", null).order("name", { ascending: true })).data ?? []
      : [];

  return (
    <div className={page}>
      <PageHeader title="Nuevo jinete" subtitle="Registra un jinete en el club." back={{ href: "/club/riders", label: "Jinetes" }} />

      <form action={createRiderAction} className={card + " max-w-2xl"}>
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

          <Field label="Nombre(s)">
            <input name="first_name" required className={input} />
          </Field>
          <Field label="Apellidos">
            <input name="last_name" required className={input} />
          </Field>
          <Field label="Correo">
            <input name="email" type="email" className={input} />
          </Field>
          <Field label="Teléfono">
            <input name="phone" type="tel" className={input} />
          </Field>
          <Field label="Notas" className="sm:col-span-2">
            <textarea name="notes" rows={3} className={input} />
          </Field>
        </div>

        <div className="mt-5 flex justify-end">
          <button type="submit" className={primary}>
            Crear jinete
          </button>
        </div>
      </form>
    </div>
  );
}
