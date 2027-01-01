import type { SortingState } from "@tanstack/react-table";
import type {
  UrlFilterConfig,
  JudgeFilterState,
  UpsolvingFilterState,
  UpsolvingFilterSearch,
  FindProblemsFilterSearch,
  JudgeFilterSearch,
} from "./urlTableFilters.js";
import {
  judgeFilterUrlConfig,
  upsolvingFilters,
  validateJudgeFilterSearch,
  validateUpsolvingFilterSearch,
  validateFindProblemsFilterSearch,
} from "./urlTableFilters.js";
import { problemJudgeSourceFilters } from "./JudgeSourceFilter.js";
import { defaultUpsolvingStatusFilters } from "./upsolvingProblemTableModel.js";

export type ProblemParticipation = "all" | "participated" | "not-participated";
export type ContestParticipation = "all" | "participated" | "not-participated";
export interface ProblemFilters extends UpsolvingFilterState {
  readonly participation: ProblemParticipation;
  readonly minRating?: number;
  readonly maxRating?: number;
  readonly selectedTags: readonly string[];
}

// LeetCode uses title case for topics that also occur in lowercase on Codeforces.
export function matchesProblemTags(tags: readonly string[] | null | undefined, selected: readonly string[]) {
  return !selected.length || !!tags?.some(tag =>
    selected.some(value => value.toLowerCase() === tag.toLowerCase()));
}

export const durationLimits = { "2h": 7200, "3h": 10800, "5h": 18000 } as const;
type DurationLimit = keyof typeof durationLimits;
const durationLimit = (value: unknown): DurationLimit | undefined =>
  typeof value === "string" && Object.hasOwn(durationLimits, value) ? value as DurationLimit : undefined;

export interface ContestFilters extends JudgeFilterState {
  readonly duration?: DurationLimit;
  readonly participation: ContestParticipation;
}

export const defaultProblemFilters: ProblemFilters = {
  participation: "all",
  searchQuery: "",
  judgeSourceFilters: problemJudgeSourceFilters,
  statusFilters: defaultUpsolvingStatusFilters,
  selectedTags: [],
};
const problemParticipation = (search: Record<string, unknown>): ProblemParticipation => {
  if (search.participation !== undefined) {
    return search.participation === "participated" || search.participation === "not-participated"
      ? search.participation
      : "all";
  }
  // Keep old shared links working without treating Upsolving as a separate view.
  return search.view === "upsolving" ? "participated" : search.view === "unparticipated" ? "not-participated" : "all";
};
const contestParticipation = (search: Record<string, unknown>): ContestParticipation => {
  if (search.participation !== undefined) {
    return search.participation === "participated" || search.participation === "not-participated"
      ? search.participation
      : "all";
  }
  return search.view === "simulated" ? "participated" : search.view === "unsimulated" ? "not-participated" : "all";
};
const rating = (value: unknown): number | undefined => {
  if (value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};
const problemSortColumns = ["score", "rating", "solvePercentage", "friendSolvedCount", "solvedAt"] as const;
export const defaultProblemSorting: SortingState = [{ id: "score", desc: true }];

export interface ProblemSearch
  extends UpsolvingFilterSearch, FindProblemsFilterSearch {
  readonly participation?: ProblemParticipation;
  readonly sort?: typeof problemSortColumns[number];
  readonly direction?: "asc" | "desc";
  readonly defaultSort?: "rating-asc";
}
export interface ContestSearch extends JudgeFilterSearch {
  readonly duration?: DurationLimit;
  readonly participation?: ContestParticipation;
}
function problemSortSearch({ sort, direction, defaultSort }: Record<string, unknown>) {
  // Older Weak topics links encoded their order as a default.
  if (sort === undefined && direction === undefined && defaultSort === "rating-asc") {
    return { sort: "rating", direction: "asc" } as const;
  }
  const column = problemSortColumns.find(id => id === sort);
  return column && (direction === "asc" || direction === "desc")
    ? { sort: column, direction } as const
    : { sort: undefined, direction: undefined };
}

export const problemSortingUrlConfig: UrlFilterConfig<SortingState> = {
  history: "push",
  fromSearch: (search) => {
    const { sort, direction } = problemSortSearch(search);
    return sort ? [{ id: sort, desc: direction === "desc" }] : defaultProblemSorting;
  },
  toSearch: ([column]) => ({
    sort: column?.id,
    direction: column ? (column.desc ? "desc" : "asc") : undefined,
    defaultSort: undefined,
  }),
};

export const validateProblemSearch = (
  search: Record<string, unknown>,
): ProblemSearch => ({
  ...validateUpsolvingFilterSearch(search),
  ...validateFindProblemsFilterSearch(search),
  ...problemSortSearch(search),
  defaultSort: undefined,
  minRating: rating(search.minRating),
  maxRating: rating(search.maxRating),
  participation:
    problemParticipation(search) === "all" ? undefined : problemParticipation(search),
});
export const validateContestSearch = (
  search: Record<string, unknown>,
): ContestSearch => ({
  ...validateJudgeFilterSearch(search),
  duration: durationLimit(search.duration),
  participation:
    contestParticipation(search) === "all" ? undefined : contestParticipation(search),
});
const problemSources = upsolvingFilters(problemJudgeSourceFilters);
export const problemFilterUrlConfig: UrlFilterConfig<ProblemFilters> = {
  fromSearch: (search) => ({
    ...problemSources.fromSearch(search),
    participation: problemParticipation(search),
    minRating: rating(search.minRating),
    maxRating: rating(search.maxRating),
    selectedTags:
      typeof search.tags === "string"
        ? [...new Set(search.tags.split(",").filter(Boolean))]
        : [],
  }),
  toSearch: (filters) => ({
    ...problemSources.toSearch(filters),
    participation: filters.participation === "all" ? undefined : filters.participation,
    // Remove the legacy parameter when editing or resetting an old shared link.
    view: undefined,
    minRating: filters.minRating,
    maxRating: filters.maxRating,
    tags:
      filters.selectedTags.length === 0
        ? undefined
        : filters.selectedTags.join(","),
  }),
};
export const contestFilterUrlConfig: UrlFilterConfig<ContestFilters> = {
  fromSearch: (search) => ({
    ...judgeFilterUrlConfig.fromSearch(search),
    duration: durationLimit(search.duration),
    participation: contestParticipation(search),
  }),
  toSearch: (filters) => ({
    ...judgeFilterUrlConfig.toSearch(filters),
    duration: filters.duration,
    participation: filters.participation === "all" ? undefined : filters.participation,
    view: undefined,
  }),
};
