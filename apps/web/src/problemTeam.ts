import type { CombinedProblemRow } from "./combinedTrainingModel.js";
import type { trpc } from "./trpc.js";

type ProblemTeam = Awaited<ReturnType<typeof trpc.findProblems.team.query>>;

// The regular snapshot already combines every profile. Recompute only when
// excluding profiles, independently of search text and the other table filters.
export function combineTeam({ members }: ProblemTeam, excluded: readonly number[]) {
  const selected = members.filter(member => !excluded.includes(member.id));
  if (selected.length === members.length) return;
  const attempted = new Set<number>();
  const firstSolves: Record<number, number> = {};
  for (const member of selected) {
    for (const [id, time] of member.submissions) {
      if (time === null) attempted.add(id);
      else firstSolves[id] = Math.min(firstSolves[id] ?? time, time);
    }
  }
  return { selected, attempted, firstSolves };
}

export function applyTeam(rows: CombinedProblemRow[], team: NonNullable<ReturnType<typeof combineTeam>>): CombinedProblemRow[] {
  return rows.map(row => {
    if (row.id === undefined || row.status === "in_progress" || row.status === "review_later") return row;
    const status = team.firstSolves[row.id] !== undefined ? "solved" : team.attempted.has(row.id) ? "attempted" : "new";
    if (row.status === status || (row.status === "upsolved" && status === "new")) return row;
    // An account-wide solve still prevents manual edits when its profile is hidden.
    return { ...row, status, statusLocked: row.status === "solved" };
  });
}
