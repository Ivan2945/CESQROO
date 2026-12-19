import Link from "next/link";

export const page = "mx-auto max-w-5xl space-y-5 text-slate-900 dark:text-slate-100";
export const card = "rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900";
export const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";
export const label = "grid gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300";
export const primary =
  "inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
export const ghost =
  "inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800";
export const danger =
  "inline-flex items-center justify-center rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950";
export const muted = "text-sm text-slate-500 dark:text-slate-400";
export const sectionTitle = "text-lg font-bold";
export const thead = "border-b border-slate-200 text-left text-xs uppercase text-slate-500 dark:border-slate-700 dark:text-slate-400";
export const th = "py-2 pr-3 font-semibold";
export const tr = "border-b border-slate-100 dark:border-slate-800";
export const td = "py-2.5 pr-3";
export const rowLink = "font-semibold text-blue-700 hover:underline dark:text-blue-400";
export const regTag = "font-mono text-xs font-semibold text-slate-500 dark:text-slate-400";

const STATUS: Record<string, { text: string; cls: string }> = {
  active: { text: "Activo", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" },
  inactive: { text: "Inactivo", cls: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300" },
  retired: { text: "Retirado", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" },
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = STATUS[status ?? ""] ?? { text: status ?? "—", cls: STATUS.inactive.cls };
  return <span className={"inline-block rounded-full px-2 py-0.5 text-xs font-semibold " + s.cls}>{s.text}</span>;
}

export function PageHeader({
  title,
  subtitle,
  back,
  action,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  action?: React.ReactNode;
}) {
  return (
    <div>
      {back ? (
        <Link href={back.href} className="text-xs font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400">
          ← {back.label}
        </Link>
      ) : null}
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p> : null}
        </div>
        {action}
      </div>
    </div>
  );
}

export function Field({ label: l, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={label + (className ? " " + className : "")}>
      <span>{l}</span>
      {children}
    </label>
  );
}

export function NoClub() {
  return (
    <div className={page}>
      <div className={card}>
        <p className={muted}>Tu perfil no tiene un club asignado. Pide a un administrador que te asigne uno.</p>
        <Link href="/club/clubs" className={rowLink + " mt-2 inline-block text-sm"}>
          Ir a Clubes
        </Link>
      </div>
    </div>
  );
}

export type TestStatus = "positive" | "expired" | "expiring" | "valid" | "none";

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function daysBetween(fromISO: string, toISO: string) {
  return Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86400000);
}

export function getTestStatus(expiresOn: string, today: string, in30: string): TestStatus {
  if (expiresOn < today) return "expired";
  if (expiresOn <= in30) return "expiring";
  return "valid";
}

export function cogginsStatus(
  t: { expires_on: string; result?: string | null } | null | undefined,
  today: string,
  in30: string
): TestStatus {
  if (!t) return "none";
  if ((t.result ?? "").toUpperCase().startsWith("POSITIV")) return "positive";
  return getTestStatus(t.expires_on, today, in30);
}

export function latestByHorse<T extends { horse_id: string; expires_on: string; test_date?: string | null }>(tests: T[]) {
  const out = new Map<string, T>();
  for (const t of tests) {
    const prev = out.get(t.horse_id);
    if (!prev || t.expires_on > prev.expires_on || (t.expires_on === prev.expires_on && (t.test_date ?? "") > (prev.test_date ?? ""))) out.set(t.horse_id, t);
  }
  return out;
}

export const TEST_BADGE: Record<TestStatus, { text: string; badge: string; row: string }> = {
  positive: {
    text: "Positivo",
    badge: "bg-red-600 text-white dark:bg-red-700",
    row: "bg-red-50 dark:bg-red-950/50",
  },
  expired: {
    text: "Vencido",
    badge: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
    row: "bg-red-50/60 dark:bg-red-950/30",
  },
  expiring: {
    text: "Por vencer",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    row: "bg-amber-50/60 dark:bg-amber-950/30",
  },
  valid: {
    text: "Vigente",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
    row: "",
  },
  none: {
    text: "Sin Coggins",
    badge: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
    row: "",
  },
};

export function TestBadge({ status }: { status: TestStatus }) {
  const s = TEST_BADGE[status];
  return <span className={"inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + s.badge}>{s.text}</span>;
}

export function Stat({
  label: l,
  value,
  href,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  href?: string;
  tone?: "red" | "amber" | "green";
}) {
  const color =
    tone === "red"
      ? "text-red-600 dark:text-red-400"
      : tone === "amber"
        ? "text-amber-600 dark:text-amber-400"
        : tone === "green"
          ? "text-emerald-600 dark:text-emerald-400"
          : "";
  const body = (
    <>
      <div className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{l}</div>
      <div className={"mt-1 text-2xl font-bold " + color}>{value}</div>
    </>
  );
  return href ? (
    <Link href={href} className={card + " block transition hover:border-blue-400 dark:hover:border-blue-500"}>
      {body}
    </Link>
  ) : (
    <div className={card}>{body}</div>
  );
}

export function Notice({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <div
      className={
        "rounded-lg px-3 py-2 text-sm " +
        (ok
          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
          : "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-300")
      }
    >
      {children}
    </div>
  );
}
