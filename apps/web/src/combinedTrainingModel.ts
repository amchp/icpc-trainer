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

// Only index the private rows. The grid reads the current window without
// copying or sorting the entire shared catalog after each private edit.
export function interleaveProblems<T extends { rating: number | null }>(
  catalog: readonly CombinedProblemRow[],
  personal: T[],
  sort?: { id: string; desc: boolean },
): Pick<readonly (CombinedProblemRow | T)[], "length" | "at"> {
  if (!personal.length) return catalog;
  if (sort?.id !== "rating") {
    // Private problems have no solve or friend statistics. Keep missing values last.
    return {
      length: catalog.length + personal.length,
      at: i => i < catalog.length ? catalog[i] : personal[i - catalog.length]
    };
  }
  const direction = sort.desc ? -1 : 1;
  const sorted = personal.toSorted((a, b) => a.rating === null || b.rating === null
    ? Number(a.rating === null) - Number(b.rating === null)
    : direction * (a.rating - b.rating));
  const positions = sorted.map((row, offset) => offset + firstMatchingIndex(
    catalog.length, i => row.rating !== null && direction * (catalog[i]!.rating - row.rating) >= 0
  ));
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
