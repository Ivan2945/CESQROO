import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { HORSE_STATUSES } from "@/lib/recordStatus";
import UndoButton from "./UndoButton";
import { NoClub, PageHeader, card, ghost, input, muted, page } from "../ui";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Entry = {
  id: number;
  tx: number;
  table_name: string;
  op: "INSERT" | "UPDATE" | "DELETE";
  pk: Record<string, string>;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
  club_ids: string[];
  actor: string | null;
  created_at: string;
  undo_of: number | null;
  undone_at: string | null;
  undone_by: string | null;
};

type SP = { club?: string; tabla?: string };

const TABLES: Record<string, string> = {
  horses: "Caballo",
  riders: "Jinete",
  rider_horses: "Vínculo jinete–caballo",
  horse_tests: "Coggins",
  circuit_memberships: "Membresía",
  circuit_membership_horses: "Caballo en membresía",
  clubs: "Club",
};

const FIELDS: Record<string, string> = {
  name: "Nombre",
  status: "Estatus",
  microchip: "Microchip",
  club_id: "Club",
  sex: "Sexo",
  birth_year: "Año",
  notes: "Notas",
  reg_number: "Registro",
  email: "Correo",
  phone: "Teléfono",
  first_name: "Nombre(s)",
  last_name: "Apellidos",
  full_name: "Nombre completo",
  test_date: "Fecha",
  expires_on: "Vence",
  result: "Resultado",
  relationship: "Relación",
  horse_id: "Caballo",
  rider_id: "Jinete",
  fee_mxn: "Cuota",
  registered_on: "Registro",
};

const SKIP = new Set(["id", "created_at", "updated_at", "source_path", "created_by"]);
const STATUS_LABEL = new Map(HORSE_STATUSES.map((s) => [s.value, s.label]));
const fmt = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Cancun", dateStyle: "medium", timeStyle: "short" });

function sevenDaysAgo() {
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
}

function str(v: unknown) {
  return v === null || v === undefined || v === "" ? "" : String(v);
}

export default async function HistorialPage({ searchParams }: { searchParams?: Promise<SP> }) {
  const { clubId, isAdmin } = await requireClubAdmin();
  if (!clubId && !isAdmin) return <NoClub />;
  const sp = (await searchParams) ?? {};
  const clubFilter = isAdmin ? (sp.club ?? "").trim() : clubId!;
  const tabla = (sp.tabla ?? "").trim();

  const since = sevenDaysAgo();
  let q = supabaseAdmin
    .from("change_log")
    .select("id, tx, table_name, op, pk, old_row, new_row, club_ids, actor, created_at, undo_of, undone_at, undone_by")
    .gte("created_at", since)
    .order("id", { ascending: false })
    .range(0, 1499);
  if (clubFilter) q = q.contains("club_ids", [clubFilter]);
  if (tabla && TABLES[tabla]) q = q.eq("table_name", tabla);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const entries = (data ?? []) as Entry[];

  const { data: clubRows } = await supabaseAdmin.from("clubs").select("id, name").order("name", { ascending: true });
  const clubs = (clubRows ?? []) as { id: string; name: string }[];
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));

  const horseIds = new Set<string>();
  const riderIds = new Set<string>();
  const memberIds = new Set<string>();
  const actorIds = new Set<string>();
  const horseName = new Map<string, string>();
  const riderName = new Map<string, string>();
  for (const e of entries) {
    const r = (e.new_row ?? e.old_row ?? {}) as Record<string, unknown>;
    if (e.actor) actorIds.add(e.actor);
    if (e.undone_by) actorIds.add(e.undone_by);
    if (e.table_name === "horses") horseName.set(str(r.id), str(r.name));
    if (e.table_name === "riders") riderName.set(str(r.id), str(r.full_name) || [str(r.first_name), str(r.last_name)].filter(Boolean).join(" "));
    if (r.horse_id) horseIds.add(str(r.horse_id));
    if (r.rider_id) riderIds.add(str(r.rider_id));
    if (r.membership_id) memberIds.add(str(r.membership_id));
  }

  const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 200) }, (_, i) => list.slice(i * 200, i * 200 + 200));
  const memberRider = new Map<string, string>();
  for (const ids of chunks([...memberIds])) {
    const { data: ms } = await supabaseAdmin.from("circuit_memberships").select("id, rider_id").in("id", ids);
    for (const m of ms ?? []) {
      memberRider.set(m.id as string, m.rider_id as string);
      riderIds.add(m.rider_id as string);
    }
  }
  for (const ids of chunks([...horseIds].filter((id) => !horseName.has(id)))) {
    const { data: hs } = await supabaseAdmin.from("horses").select("id, name").in("id", ids);
    for (const h of hs ?? []) horseName.set(h.id as string, h.name as string);
  }
  for (const ids of chunks([...riderIds].filter((id) => !riderName.has(id)))) {
    const { data: rs } = await supabaseAdmin.from("riders").select("id, full_name, first_name, last_name").in("id", ids);
    for (const r of rs ?? []) riderName.set(r.id as string, (r.full_name as string) || [r.first_name, r.last_name].filter(Boolean).join(" "));
  }
  const actorName = new Map<string, string>();
  for (const ids of chunks([...actorIds])) {
    const { data: ps } = await supabaseAdmin.from("profiles").select("user_id, name").in("user_id", ids);
    for (const p of ps ?? []) actorName.set(p.user_id as string, (p.name as string) || "Usuario");
  }

  const value = (field: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    if (field === "status") return STATUS_LABEL.get(String(v)) ?? String(v);
    if (field === "club_id") return clubName.get(String(v)) ?? "otro club";
    if (field === "horse_id") return horseName.get(String(v)) ?? "caballo";
    if (field === "rider_id") return riderName.get(String(v)) ?? "jinete";
    return String(v);
  };

  const subject = (e: Entry) => {
    const r = (e.new_row ?? e.old_row ?? {}) as Record<string, unknown>;
    switch (e.table_name) {
      case "horses":
        return str(r.name) || "caballo";
      case "riders":
        return riderName.get(str(r.id)) || "jinete";
      case "clubs":
        return str(r.name) || "club";
      case "horse_tests":
        return `${horseName.get(str(r.horse_id)) ?? "caballo"}${r.test_date ? ` (${str(r.test_date)})` : ""}`;
      case "rider_horses":
        return `${riderName.get(str(r.rider_id)) ?? "jinete"} ↔ ${horseName.get(str(r.horse_id)) ?? "caballo"}`;
      case "circuit_memberships":
        return riderName.get(str(r.rider_id)) ?? "jinete";
      case "circuit_membership_horses":
        return `${horseName.get(str(r.horse_id)) ?? "caballo"} · ${riderName.get(memberRider.get(str(r.membership_id)) ?? "") ?? "membresía"}`;
      default:
        return "";
    }
  };

  const describe = (e: Entry) => {
    const what = TABLES[e.table_name] ?? e.table_name;
    const verb = e.op === "INSERT" ? "Creó" : e.op === "DELETE" ? "Eliminó" : "Modificó";
    const head = `${verb} ${what.toLowerCase()}: ${subject(e)}`;
    if (e.op !== "UPDATE" || !e.old_row || !e.new_row) return head;
    const changes = Object.keys(e.new_row)
      .filter((k) => !SKIP.has(k) && JSON.stringify(e.old_row![k]) !== JSON.stringify(e.new_row![k]))
      .map((k) => `${FIELDS[k] ?? k}: ${value(k, e.old_row![k])} → ${value(k, e.new_row![k])}`);
    return changes.length ? `${head} · ${changes.join(" · ")}` : head;
  };

  type Group = { txs: number[]; entries: Entry[]; actor: string | null; at: string };
  const groups: Group[] = [];
  for (const e of entries) {
    const g = groups[groups.length - 1];
    const sameTx = g && g.txs.includes(e.tx);
    const close =
      g &&
      g.actor === e.actor &&
      Math.abs(new Date(g.entries[g.entries.length - 1].created_at).getTime() - new Date(e.created_at).getTime()) <= 5000 &&
      !!g.entries[0].undone_at === !!e.undone_at &&
      !!g.entries[0].undo_of === !!e.undo_of;
    if (g && (sameTx || close)) {
      g.entries.push(e);
      if (!g.txs.includes(e.tx)) g.txs.push(e.tx);
    } else {
      groups.push({ txs: [e.tx], entries: [e], actor: e.actor, at: e.created_at });
    }
  }

  const link = (next: Partial<SP>) => {
    const p = new URLSearchParams();
    const c = next.club !== undefined ? next.club : isAdmin ? clubFilter : "";
    const t = next.tabla !== undefined ? next.tabla : tabla;
    if (c) p.set("club", c);
    if (t) p.set("tabla", t);
    const s = p.toString();
    return `/club/historial${s ? `?${s}` : ""}`;
  };

  return (
    <div className={page}>
      <PageHeader title="Historial de cambios" subtitle="Últimos 7 días · se pueden deshacer operaciones completas" />

      <form method="get" className="flex flex-wrap items-end gap-3">
        {isAdmin ? (
          <select name="club" defaultValue={clubFilter} className={input + " w-56"} aria-label="Club">
            <option value="">Todos los clubes</option>
            {clubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
        <select name="tabla" defaultValue={tabla} className={input + " w-56"} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {Object.entries(TABLES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button type="submit" className={ghost + " py-2"}>
          Filtrar
        </button>
        <a href={link({ club: "", tabla: "" })} className={ghost + " py-2"}>
          Limpiar
        </a>
      </form>

      {groups.length ? (
        <div className="space-y-3">
          {groups.map((g) => {
            const undone = g.entries.every((e) => e.undone_at);
            const isUndo = g.entries.every((e) => e.undo_of);
            const canUndo = !undone && (isAdmin || g.entries.every((e) => (e.club_ids ?? []).includes(clubId ?? "")));
            const lines = g.entries.map(describe);
            const undoneBy = g.entries[0].undone_by ? actorName.get(g.entries[0].undone_by) ?? "un usuario" : null;
            return (
              <section key={`${g.txs[0]}-${g.entries[0].id}`} className={card + (undone ? " opacity-60" : "")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">
                      {fmt.format(new Date(g.at))} · {g.actor ? actorName.get(g.actor) ?? "Usuario" : "Sistema"}
                      {isUndo ? <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs dark:bg-slate-700">Deshacer</span> : null}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {g.entries.length} cambio{g.entries.length === 1 ? "" : "s"}
                      {undone ? ` · deshecho${undoneBy ? ` por ${undoneBy}` : ""}` : ""}
                    </div>
                  </div>
                  {canUndo ? <UndoButton txs={g.txs} summary={lines.slice(0, 5).join("\n") + (lines.length > 5 ? `\n… y ${lines.length - 5} más` : "")} /> : null}
                </div>
                <ul className="mt-2 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                  {lines.slice(0, 8).map((l, i) => (
                    <li key={i} className="break-words">
                      {l}
                    </li>
                  ))}
                </ul>
                {lines.length > 8 ? (
                  <details className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                    <summary className="cursor-pointer text-xs font-semibold text-blue-700 dark:text-blue-400">Ver {lines.length - 8} más</summary>
                    <ul className="mt-1 space-y-1">
                      {lines.slice(8).map((l, i) => (
                        <li key={i} className="break-words">
                          {l}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <p className={muted}>No hay cambios en los últimos 7 días.</p>
      )}
    </div>
  );
}
