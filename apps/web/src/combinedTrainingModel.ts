import type {
  ContestFinderRow,
  FindProblemRow,
  UpsolvingContestRow,
  UpsolvingProblemRow,
} from "@icpc-trainer/api";
import {
  toSearchableUpsolvingProblemRow,
  type SearchableUpsolvingProblemRow,
} from "./upsolvingProblemTableModel.js";

export interface CombinedProblemRow extends SearchableUpsolvingProblemRow {
  readonly tags: readonly string[];
  readonly inUpsolving: boolean;
  readonly inCatalog: boolean;
}
export const problemKey = (
  row: Pick<UpsolvingProblemRow, "judge" | "problemJudgeId">,
): string => `${row.judge}:${row.problemJudgeId}`;
export function combineProblems(
  catalog: readonly FindProblemRow[],
  upsolving: readonly UpsolvingProblemRow[],
): CombinedProblemRow[] {
  const rows = new Map<string, CombinedProblemRow>();
  for (const row of catalog) {
    const problem = {
      ...row,
      judge: "codeforces" as const,
      status: row.status ?? "new",
    };
    rows.set(problemKey(problem), {
      ...toSearchableUpsolvingProblemRow(problem),
      tags: row.tags,
      inCatalog: true,
      inUpsolving: false,
    });
  }
  for (const row of upsolving) {
    const key = problemKey(row);
    const existing = rows.get(key);
    rows.set(key, {
      ...toSearchableUpsolvingProblemRow(row),
      tags: row.tags ?? existing?.tags ?? [],
      inCatalog: existing !== undefined,
      inUpsolving: true,
    });
  }
  return [...rows.values()];
}
export interface CombinedContestRow {
  readonly key: string;
  readonly judge: UpsolvingContestRow["judge"];
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly simulated: boolean;
  readonly problemCount: number | null;
  readonly solvedCount: number | null;
  readonly friendCount: number | null;
  readonly handles: readonly string[];
}
export function combineContests(
  finder: readonly ContestFinderRow[],
  simulated: readonly UpsolvingContestRow[],
): CombinedContestRow[] {
  const rows = new Map<string, CombinedContestRow>();
  for (const row of finder) {
    const key = `${row.judge}:${row.judgeId}`;
    rows.set(key, {
      ...row,
      key,
      simulated: false,
      problemCount: null,
      solvedCount: null,
    });
  }
  for (const row of simulated) {
    const key = `${row.judge}:${row.judgeId}`;
    const existing = rows.get(key);
    rows.set(key, {
      ...row,
      key,
      simulated: true,
      friendCount: existing?.friendCount ?? null,
      handles: existing?.handles ?? [],
    });
  }
  return [...rows.values()];
}
