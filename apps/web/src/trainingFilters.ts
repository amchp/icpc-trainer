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
export interface ContestFilters extends JudgeFilterState {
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
export interface ProblemSearch
  extends UpsolvingFilterSearch, FindProblemsFilterSearch {
  readonly participation?: ProblemParticipation;
}
export interface ContestSearch extends JudgeFilterSearch {
  readonly participation?: ContestParticipation;
}
export const validateProblemSearch = (
  search: Record<string, unknown>,
): ProblemSearch => ({
  ...validateUpsolvingFilterSearch(search),
  ...validateFindProblemsFilterSearch(search),
  minRating: rating(search.minRating),
  maxRating: rating(search.maxRating),
  participation:
    problemParticipation(search) === "all" ? undefined : problemParticipation(search),
});
export const validateContestSearch = (
  search: Record<string, unknown>,
): ContestSearch => ({
  ...validateJudgeFilterSearch(search),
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
    participation: contestParticipation(search),
  }),
  toSearch: (filters) => ({
    ...judgeFilterUrlConfig.toSearch(filters),
    participation: filters.participation === "all" ? undefined : filters.participation,
    view: undefined,
  }),
};
