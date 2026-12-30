export const REVISIT_OUTCOMES = ["unaided", "hint", "solution"] as const;
export type RevisitOutcome = typeof REVISIT_OUTCOMES[number];

export interface RevisitState {
  at: number;
  reviews: RevisitOutcome[];
}

export const utcDay = (time: number) => Math.floor(time / 86_400_000) * 86_400_000;

// Keep month-end solves in the following month, including leap years.
export function nextRevisit(time: number): number {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const end = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(end, date.getUTCDate()));
}

export function revisitDue(solvedAt: number, state: RevisitState | null): number | null {
  if (state && (state.reviews.length >= 2 || state.reviews.includes("unaided"))) return null;
  return nextRevisit(state?.at ?? solvedAt);
}
