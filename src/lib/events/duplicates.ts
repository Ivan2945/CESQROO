import { binomioDayKey } from "@/lib/events/classCounts";
import { uniqueDays } from "@/lib/events/splitDays";

export type DupEntry = {
  rider_id: string | null;
  rider_name: string;
  horse_id: string | null;
  horse_name: string;
  height: string;
  section: string;
  days: string[] | null;
};

const keysOf = (e: DupEntry) => uniqueDays(Array.isArray(e.days) ? e.days : []).map((day) => ({ day, key: binomioDayKey(e, day) }));

export function newDuplicates(
  untouched: DupEntry[],
  proposed: { next: DupEntry; previous: DupEntry | null }[]
): { entry: DupEntry; day: string }[] {
  const counts = new Map<string, number>();
  for (const e of [...untouched, ...proposed.map((p) => p.next)]) {
    for (const { key } of keysOf(e)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const reported = new Set<string>();
  const conflicts: { entry: DupEntry; day: string }[] = [];
  for (const { next, previous } of proposed) {
    const before = new Set(previous ? keysOf(previous).map((k) => k.key) : []);
    for (const { day, key } of keysOf(next)) {
      if ((counts.get(key) ?? 0) < 2 || before.has(key) || reported.has(key)) continue;
      reported.add(key);
      conflicts.push({ entry: next, day });
    }
  }
  return conflicts;
}
