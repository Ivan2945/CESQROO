export type TestStatus = "positive" | "expired" | "expiring" | "valid" | "none";

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getTestStatus(expiresOn: string, today: string, in30: string): TestStatus {
  if (expiresOn < today) return "expired";
  if (expiresOn <= in30) return "expiring";
  return "valid";
}

export function cogginsStatus(t: { expires_on: string; result?: string | null } | null | undefined, today: string, in30: string): TestStatus {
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

export const COGGINS_TEXT: Record<TestStatus, string> = {
  positive: "Coggins POSITIVO",
  expired: "Coggins vencido",
  expiring: "Coggins por vencer",
  valid: "Coggins vigente",
  none: "Sin Coggins",
};
