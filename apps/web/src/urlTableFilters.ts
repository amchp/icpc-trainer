import { JUDGES } from "@icpc-trainer/shared";
import { functionalUpdate, type OnChangeFn } from "@tanstack/react-table";
import { replaceEqualDeep, useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";

import {
  defaultJudgeSourceFilters,
  type JudgeSourceFilterId
} from "./JudgeSourceFilter.js";
import { isValidLocalDate } from "./leaderboardDates.js";
import {
  defaultUpsolvingStatusFilters,
  upsolvingStatusFilterOptions,
  type UpsolvingStatusFilter
} from "./upsolvingProblemTableModel.js";

type SearchRecord = Record<string, unknown>;
type NavigateSearch = (options: {
  readonly replace: boolean;
  readonly search: (previous: SearchRecord) => SearchRecord;
}) => Promise<void>;

export interface JudgeFilterSearch {
  readonly q?: string;
  readonly judges?: string;
}

export interface UpsolvingFilterSearch extends JudgeFilterSearch {
  readonly status?: string;
}

export interface FindProblemsFilterSearch {
  readonly q?: string;
  readonly minRating?: number;
  readonly maxRating?: number;
  readonly tags?: string;
}

export interface LeaderboardFilterSearch {
  readonly scope?: string;
  readonly judge?: string;
  readonly from?: string;
  readonly through?: string;
}

export interface JudgeFilterState {
  readonly searchQuery: string;
  readonly judgeSourceFilters: readonly JudgeSourceFilterId[];
}

export interface UpsolvingFilterState extends JudgeFilterState {
  readonly statusFilters: readonly UpsolvingStatusFilter[];
}

export interface FindProblemsFilterState {
  readonly searchQuery: string;
  readonly minRating: number;
  readonly maxRating: number;
  readonly selectedTags: readonly string[];
}

export type LeaderboardScopeFilter = "all" | "profiles" | "friends" | "class";

export interface LeaderboardFilterState {
  readonly scope: LeaderboardScopeFilter;
  readonly judge: JUDGES | "all";
  readonly startDate: string;
  readonly endDate: string;
}

export interface UrlFilterConfig<TFilterState> {
  readonly history?: "replace" | "push";
  readonly fromSearch: (search: SearchRecord) => TFilterState;
  readonly toSearch: (filters: TFilterState) => SearchRecord;
}

const defaultMinRating = 800;
const defaultMaxRating = 2400;
const upsolvingStatusSet = new Set<string>(upsolvingStatusFilterOptions);
const leaderboardScopes = new Set<LeaderboardScopeFilter>([
  "all",
  "profiles",
  "friends",
  "class"
]);

const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

const optionalNumber = (value: unknown): number | undefined => {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string" && value !== ""
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
};

const optionalDate = (value: unknown): string | undefined => {
  const parsed = optionalString(value);
  return parsed !== undefined && isValidLocalDate(parsed) ? parsed : undefined;
};

const uniqueCsvValues = (value: unknown): readonly string[] => {
  if (typeof value !== "string" || value === "") {
    return [];
  }

  return [...new Set(value.split(",").filter((item) => item !== ""))];
};

const judgeSourcesFromSearch = (value: unknown, sources: readonly JudgeSourceFilterId[]) => {
  if (value === undefined) return sources;
  if (value === "none") return [];
  const selected = uniqueCsvValues(value);
  const valid = sources.filter(source => selected.includes(source));
  return valid.length === 0 ? sources : valid;
};

const judgeSourcesToSearch = (selected: readonly JudgeSourceFilterId[], sources: readonly JudgeSourceFilterId[]) => {
  if (selected.length === sources.length && sources.every(source => selected.includes(source))) return undefined;
  return selected.length === 0 ? "none" : selected.join(",");
};

const upsolvingStatusesFromSearch = (value: unknown): readonly UpsolvingStatusFilter[] => {
  if (value === undefined) {
    return defaultUpsolvingStatusFilters;
  }
  if (value === "none") {
    return [];
  }
  if (value === "all") {
    return upsolvingStatusFilterOptions;
  }

  const selected = new Set(uniqueCsvValues(value).filter((status) => upsolvingStatusSet.has(status)));
  const validStatuses = upsolvingStatusFilterOptions.filter((status) => selected.has(status));
  return validStatuses.length === 0 ? defaultUpsolvingStatusFilters : validStatuses;
};

const upsolvingStatusesToSearch = (statuses: readonly UpsolvingStatusFilter[]): string | undefined => {
  if (
    statuses.length === defaultUpsolvingStatusFilters.length &&
    defaultUpsolvingStatusFilters.every((status) => statuses.includes(status))
  ) {
    return undefined;
  }
  return statuses.length === 0 ? "none" : statuses.join(",");
};

export const validateJudgeFilterSearch = (search: SearchRecord): JudgeFilterSearch => ({
  q: optionalString(search.q),
  judges: optionalString(search.judges)
});

export const validateUpsolvingFilterSearch = (search: SearchRecord): UpsolvingFilterSearch => ({
  ...validateJudgeFilterSearch(search),
  status: optionalString(search.status)
});

export const validateFindProblemsFilterSearch = (search: SearchRecord): FindProblemsFilterSearch => ({
  q: optionalString(search.q),
  minRating: optionalNumber(search.minRating),
  maxRating: optionalNumber(search.maxRating),
  tags: optionalString(search.tags)
});

export const validateLeaderboardFilterSearch = (search: SearchRecord): LeaderboardFilterSearch => ({
  scope: optionalString(search.scope),
  judge: optionalString(search.judge),
  from: optionalDate(search.from),
  through: optionalDate(search.through)
});

function judgeFilters(sources: readonly JudgeSourceFilterId[]): UrlFilterConfig<JudgeFilterState> {
  return {
    fromSearch: (search) => ({
      searchQuery: optionalString(search.q) ?? "",
      judgeSourceFilters: judgeSourcesFromSearch(search.judges, sources)
    }),
    toSearch: (filters) => ({
      q: filters.searchQuery === "" ? undefined : filters.searchQuery,
      judges: judgeSourcesToSearch(filters.judgeSourceFilters, sources)
    })
  };
}

export const judgeFilterUrlConfig = judgeFilters(defaultJudgeSourceFilters);

export function upsolvingFilters(sources: readonly JudgeSourceFilterId[]): UrlFilterConfig<UpsolvingFilterState> {
  const judges = judgeFilters(sources);
  return {
    fromSearch: (search) => ({
      ...judges.fromSearch(search),
      statusFilters: upsolvingStatusesFromSearch(search.status)
    }),
    toSearch: (filters) => ({
      ...judges.toSearch(filters),
      status: upsolvingStatusesToSearch(filters.statusFilters)
    })
  };
}

export const upsolvingFilterUrlConfig = upsolvingFilters(defaultJudgeSourceFilters);

export const findProblemsFilterUrlConfig: UrlFilterConfig<FindProblemsFilterState> = {
  fromSearch: (search) => ({
    searchQuery: optionalString(search.q) ?? "",
    minRating: optionalNumber(search.minRating) ?? defaultMinRating,
    maxRating: optionalNumber(search.maxRating) ?? defaultMaxRating,
    selectedTags: uniqueCsvValues(search.tags)
  }),
  toSearch: (filters) => ({
    q: filters.searchQuery === "" ? undefined : filters.searchQuery,
    minRating: filters.minRating === defaultMinRating ? undefined : filters.minRating,
    maxRating: filters.maxRating === defaultMaxRating ? undefined : filters.maxRating,
    tags: filters.selectedTags.length === 0 ? undefined : filters.selectedTags.join(",")
  })
};

export const leaderboardFilterUrlConfig: UrlFilterConfig<LeaderboardFilterState> = {
  fromSearch: (search) => {
    const scope = optionalString(search.scope);
    const judge = optionalString(search.judge);
    return {
      scope: scope !== undefined && leaderboardScopes.has(scope as LeaderboardScopeFilter)
        ? scope as LeaderboardScopeFilter
        : "all",
      judge: judge === JUDGES.Codeforces || judge === JUDGES.Qoj ? judge : "all",
      startDate: optionalDate(search.from) ?? "",
      endDate: optionalDate(search.through) ?? ""
    };
  },
  toSearch: (filters) => ({
    scope: filters.scope === "all" ? undefined : filters.scope,
    judge: filters.judge === "all" ? undefined : filters.judge,
    from: filters.startDate === "" ? undefined : filters.startDate,
    through: filters.endDate === "" ? undefined : filters.endDate
  })
};

/**
 * Controls a filter state with TanStack Table-compatible updater functions while
 * storing the state in TanStack Router search params.
 */
export const useUrlTableFilters = <TFilterState,>(
  config: UrlFilterConfig<TFilterState>
): readonly [TFilterState, OnChangeFn<TFilterState>] => {
  // Preserve equal tag, judge and status arrays across search-only navigation.
  const select = useMemo(() => {
    let previous: TFilterState | undefined;
    return (search: SearchRecord) => {
      const next = config.fromSearch(search);
      previous = previous === undefined ? next : replaceEqualDeep(previous, next);
      return previous;
    };
  }, [config]);
  const search = useSearch({ strict: false });
  const filters = useMemo(() => select(search as SearchRecord), [select, search]);
  const navigate = useNavigate();
  // The adapter is intentionally route-agnostic; each route's validator owns
  // the concrete search shape while this callback only patches its filter keys.
  const navigateSearch = navigate as unknown as NavigateSearch;
  const onFiltersChange = useCallback<OnChangeFn<TFilterState>>((updater) => {
    void navigateSearch({
      replace: config.history !== "push",
      search: (previous) => ({
        ...previous,
        ...config.toSearch(functionalUpdate(updater, config.fromSearch(previous as SearchRecord)))
      })
    });
  }, [config, navigateSearch]);

  return [filters, onFiltersChange];
};
