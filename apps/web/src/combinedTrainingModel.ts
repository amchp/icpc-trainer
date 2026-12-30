import type {
  ContestFinderRow,
  FindProblemRow,
  UpsolvingContestRow,
  UpsolvingProblemRow,
} from "@icpc-trainer/api";
import type { practiceScore } from "./practiceScore.js";
import { judgeSearchText } from "./JudgeDisplay.js";
import {
  toSearchableUpsolvingProblemRow,
  type SearchableUpsolvingProblemRow,
} from "./upsolvingProblemTableModel.js";

export interface CombinedProblemRow extends SearchableUpsolvingProblemRow {
  readonly practice?: ReturnType<typeof practiceScore>;
  readonly tags: readonly string[];
  readonly inUpsolving: boolean;
  // Only the full snapshot has a stable database ID.
  readonly id?: number;
  readonly inCatalog: boolean;
}
export const problemKey = (
  row: Pick<UpsolvingProblemRow, "judge" | "problemJudgeId">,
): string => `${row.judge}:${row.problemJudgeId}`;
// React Query preserves unchanged input objects. Weak keys let removed pages and
// signed-out users release the derived rows along with the underlying data.
const catalogRows = new WeakMap<FindProblemRow, CombinedProblemRow>();
const simulatedRows = new WeakMap<UpsolvingProblemRow, CombinedProblemRow>();
const noTags: readonly string[] = [];

export function combineProblems(
  catalog: readonly FindProblemRow[],
  upsolving: readonly UpsolvingProblemRow[],
): CombinedProblemRow[] {
  const rows = new Map<string, CombinedProblemRow>();
  for (const row of catalog) {
    let item = catalogRows.get(row);
    if (!item) {
      item = {
        ...toSearchableUpsolvingProblemRow({ ...row, judge: "codeforces", status: row.status ?? "new" }),
        tags: row.tags,
        inCatalog: true,
        inUpsolving: false,
      };
      catalogRows.set(row, item);
    }
    rows.set(problemKey(item), item);
  }
  for (const row of upsolving) {
    const key = problemKey(row);
    const existing = rows.get(key);
    const tags = row.tags ?? existing?.tags ?? noTags;
    const inCatalog = existing?.inCatalog ?? false;
    let item = simulatedRows.get(row);
    if (!item || item.inCatalog !== inCatalog || item.tags !== tags) {
      item = { ...toSearchableUpsolvingProblemRow(row), tags, inCatalog, inUpsolving: true };
      simulatedRows.set(row, item);
    }
    rows.set(key, item);
  }
  return [...rows.values()];
}
function firstMatchingIndex(length: number, matches: (index: number) => boolean) {
  let start = 0;
  let end = length;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    if (matches(mid)) end = mid;
    else start = mid + 1;
  }
  return start;
}

// Merge LeetCode and private rows into the pre-sorted catalog without
// copying the entire catalog when the viewer edits a saved problem.
export function interleaveProblems<T extends { rating: number | null; solvePercentage?: number | null }>(
  catalog: readonly CombinedProblemRow[],
  additional: T[],
  sort?: { id: string; desc: boolean },
): Pick<readonly (CombinedProblemRow | T)[], "length" | "at"> {
  if (!additional.length) return catalog;
  const { id: key, desc } = sort ?? {};
  if (key !== "rating" && key !== "solvePercentage") {
    return {
      length: catalog.length + additional.length,
      at: i => i < catalog.length ? catalog[i] : additional[i - catalog.length]
    };
  }
  const direction = desc ? -1 : 1;
  // Missing statistics sort last in both directions. Zero is a known value.
  const sorted = additional.toSorted((a, b) => {
    const left = a[key];
    const right = b[key];
    return left == null || right == null
      ? Number(left == null) - Number(right == null)
      : direction * (left - right);
  });
  const positions = sorted.map((row, offset) => {
    const value = row[key];
    return offset + (value == null ? catalog.length : firstMatchingIndex(
      catalog.length, i => direction * (catalog[i]![key] - value) >= 0
    ));
  });
  return {
    length: catalog.length + sorted.length,
    at(index) {
      const before = firstMatchingIndex(positions.length, i => positions[i]! >= index);
      return positions[before] === index ? sorted[before] : catalog[index - before];
    }
  };
}

export interface CombinedContestRow {
  readonly key: string;
  readonly searchText: string;
  readonly judge: UpsolvingContestRow["judge"];
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly durationSeconds: number | null;
  readonly simulated: boolean;
  readonly problemCount: number | null;
  readonly solvedCount: number | null;
  readonly friendCount: number | null;
  readonly handles: readonly string[];
}
const contestSearchText = (
  row: ContestFinderRow | UpsolvingContestRow,
  handles: readonly string[],
): string => [row.name, row.judgeId, judgeSearchText(row.judge), ...handles].join(" ").toLowerCase();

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
      searchText: contestSearchText(row, row.handles),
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
      searchText: contestSearchText(row, existing?.handles ?? []),
      simulated: true,
      friendCount: existing?.friendCount ?? null,
      handles: existing?.handles ?? [],
    });
  }
  return [...rows.values()];
}
