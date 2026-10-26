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
  upsolvingFilterUrlConfig,
  validateJudgeFilterSearch,
  validateUpsolvingFilterSearch,
  validateFindProblemsFilterSearch,
} from "./urlTableFilters.js";
import { defaultJudgeSourceFilters } from "./JudgeSourceFilter.js";
import { defaultUpsolvingStatusFilters } from "./upsolvingProblemTableModel.js";

/** "upsolving" keeps problems from contests your team participated in; "unparticipated" keeps the rest. */
export type ProblemView = "all" | "upsolving" | "unparticipated";
export type ContestView = "all" | "unsimulated" | "simulated";
export interface ProblemFilters extends UpsolvingFilterState {
  readonly view: ProblemView;
  readonly minRating?: number;
  readonly maxRating?: number;
  readonly selectedTags: readonly string[];
}
export interface ContestFilters extends JudgeFilterState {
  readonly view: ContestView;
}

export const defaultProblemFilters: ProblemFilters = {
  view: "all",
  searchQuery: "",
  judgeSourceFilters: defaultJudgeSourceFilters,
  statusFilters: defaultUpsolvingStatusFilters,
  selectedTags: [],
};
const problemView = (value: unknown): ProblemView =>
  value === "upsolving" || value === "unparticipated" ? value : "all";
const contestView = (value: unknown): ContestView =>
  value === "unsimulated" || value === "simulated" ? value : "all";
const rating = (value: unknown): number | undefined => {
  if (value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};
export interface ProblemSearch
  extends UpsolvingFilterSearch, FindProblemsFilterSearch {
  readonly view?: ProblemView;
}
export interface ContestSearch extends JudgeFilterSearch {
  readonly view?: ContestView;
}
export const validateProblemSearch = (
  search: Record<string, unknown>,
): ProblemSearch => ({
  ...validateUpsolvingFilterSearch(search),
  ...validateFindProblemsFilterSearch(search),
  minRating: rating(search.minRating),
  maxRating: rating(search.maxRating),
  view:
    problemView(search.view) === "all" ? undefined : problemView(search.view),
});
export const validateContestSearch = (
  search: Record<string, unknown>,
): ContestSearch => ({
  ...validateJudgeFilterSearch(search),
  view:
    contestView(search.view) === "all" ? undefined : contestView(search.view),
});
export const problemFilterUrlConfig: UrlFilterConfig<ProblemFilters> = {
  fromSearch: (search) => ({
    ...upsolvingFilterUrlConfig.fromSearch(search),
    view: problemView(search.view),
    minRating: rating(search.minRating),
    maxRating: rating(search.maxRating),
    selectedTags:
      typeof search.tags === "string"
        ? [...new Set(search.tags.split(",").filter(Boolean))]
        : [],
  }),
  toSearch: (filters) => ({
    ...upsolvingFilterUrlConfig.toSearch(filters),
    view: filters.view === "all" ? undefined : filters.view,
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
    view: contestView(search.view),
  }),
  toSearch: (filters) => ({
    ...judgeFilterUrlConfig.toSearch(filters),
    view: filters.view === "all" ? undefined : filters.view,
  }),
};
