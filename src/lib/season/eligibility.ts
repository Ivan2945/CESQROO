export type EligibilityStatus = "eligible" | "awaiting_final" | "possible" | "out";

export type Eligibility = {
  status: EligibilityStatus;
  attended: number;
  missing: number;
  awardPlace: number | null;
};

export function requiredShows(totalShows: number, minPct: number): number {
  return Math.min(totalShows - 1, Math.ceil((totalShows * minPct) / 100));
}

export type EligibilityContext = {
  required: number;
  regularTotal: number;
  regularDone: string[];
  finalId: string | null;
  finalDone: boolean;
};

export function eligibilityContext(input: {
  shows: number | null;
  minPct: number;
  finalId: string | null;
  eventIds: string[];
  doneIds: string[];
}): EligibilityContext | null {
  if (!input.shows) return null;
  const finalId = input.finalId && input.eventIds.includes(input.finalId) ? input.finalId : null;
  const regular = input.eventIds.filter((id) => id !== finalId);
  const regularTotal = Math.max(input.shows - 1, regular.length);
  return {
    required: requiredShows(regularTotal + 1, input.minPct),
    regularTotal,
    regularDone: input.doneIds.filter((id) => id !== finalId),
    finalId,
    finalDone: !!finalId && input.doneIds.includes(finalId),
  };
}

export function rowStatus(ctx: EligibilityContext, attendedIds: string[], closed = false): Omit<Eligibility, "awardPlace"> {
  const regular = new Set(attendedIds.filter((id) => id !== ctx.finalId));
  const attended = regular.size;
  const missing = Math.max(0, ctx.required - attended);
  if (closed) return { status: "out", attended, missing };
  const rodeFinal = !!ctx.finalId && attendedIds.includes(ctx.finalId);
  if (missing === 0 && rodeFinal) return { status: "eligible", attended, missing };
  if (ctx.finalDone) return { status: "out", attended, missing };
  if (missing === 0) return { status: "awaiting_final", attended, missing };
  const missed = ctx.regularDone.filter((id) => !regular.has(id)).length;
  return { status: ctx.regularTotal - missed >= ctx.required ? "possible" : "out", attended, missing };
}

export function withAwardPlaces<T extends { points: number; eligibility: Omit<Eligibility, "awardPlace"> }>(
  rows: T[]
): (T & { eligibility: Eligibility })[] {
  let position = 0;
  let place = 0;
  let previous: number | null = null;
  return rows.map((r) => {
    if (r.eligibility.status === "out") return { ...r, eligibility: { ...r.eligibility, awardPlace: null } };
    position += 1;
    if (previous === null || r.points !== previous) {
      place = position;
      previous = r.points;
    }
    return { ...r, eligibility: { ...r.eligibility, awardPlace: place } };
  });
}
