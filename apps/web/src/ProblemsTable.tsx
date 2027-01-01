import { useFeatureView, useUsage } from "./usage.js";
import type {
  FindProblemsOverview,
  UpsolvingProblemRow,
} from "@icpc-trainer/api";
import { filterLeetcode, useLeetcodeCells, type LeetcodeRow } from "./LeetcodeCatalog.js";
import { parseProblemLink, type UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import {
  createRow,
  flexRender,
  getCoreRowModel,
  useReactTable,
  type OnChangeFn,
  type SortingState,
} from "@tanstack/react-table";
import { Shuffle } from "lucide-react";
import { lazy, Suspense, useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from "./components/ui.js";
import { matchesPrivate, PrivateDialog, usePrivateProblemCells, type PrivateProblem } from "./PrivateProblems.js";
import { RatingRangeFilter } from "./RatingRangeFilter.js";
import {
  combineProblems,
  interleaveProblems,
  problemKey,
  type CombinedProblemRow,
} from "./combinedTrainingModel.js";
import { matchesProblemTags, problemTopic } from "./problemTopics.js";
import { TagFilterDropdown } from "./FindProblemsTableFilters.js";
import {
  JudgeSourceFilterDropdown,
  judgeSourceForLink,
  problemJudgeSourceFilters,
} from "./JudgeSourceFilter.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { compareText } from "./i18n/format.js";
import { FilterSelectMenu } from "./FilterSelectMenu.js";
import { TableFilterBar, FilterField } from "./TableFilterBar.js";
import {
  defaultProblemFilters,
  defaultProblemSorting,
  type ProblemFilters,
} from "./trainingFilters.js";
import { ProblemTeamFilter, type ProblemTeamState } from "./ProblemTeamFilter.js";
import { createUpsolvingProblemColumns, SortableHeader } from "./upsolvingProblemTableModel.js";
import { StatusFilterDropdown } from "./UpsolvingProblemTableFilters.js";
import { VirtualGridTable } from "./VirtualGridTable.js";

const PracticeScoreDialog = lazy(() => import("./PracticeScoreDialog.js"));

export function ProblemsTable({
  team,
  catalog,
  snapshotRows,
  privateRows = [],
  leetcode = [],
  onLeetcodeStatusChange,
  upsolving,
  filters: controlledFilters,
  onFiltersChange,
  sorting: controlledSorting,
  onSortingChange,
  partial = false,
  onStatusChange,
  saving = false,
}: {
  readonly team?: ProblemTeamState;
  readonly catalog?: FindProblemsOverview;
  readonly leetcode?: LeetcodeRow[];
  readonly onLeetcodeStatusChange?: (input: { clistId: number; status: UpsolvingManualProblemStatus | null }) => void;
  readonly privateRows?: PrivateProblem[];
  readonly snapshotRows?: CombinedProblemRow[];
  readonly upsolving: readonly UpsolvingProblemRow[];
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
  readonly sorting?: SortingState;
  readonly onSortingChange?: OnChangeFn<SortingState>;
  readonly partial?: boolean;
  readonly onStatusChange?: (
    row: UpsolvingProblemRow,
    status: UpsolvingManualProblemStatus | null,
  ) => void;
  readonly saving?: boolean;
}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { t: problemsT } = useTranslation("findProblems");
  const { t: upsolvingT } = useTranslation("upsolving");
  const { locale } = useLocale();
  const [localFilters, setLocalFilters] = useState(defaultProblemFilters);
  const filters = controlledFilters ?? localFilters;
  const setFilters = onFiltersChange ?? setLocalFilters;
  const patch = (next: Partial<ProblemFilters>) =>
    setFilters((current) => ({ ...current, ...next }));
  const [localSorting, setLocalSorting] = useState(defaultProblemSorting);
  const sorting = controlledSorting ?? localSorting;
  const rows = useMemo(
    () => snapshotRows ?? combineProblems(catalog?.rows ?? [], upsolving),
    [snapshotRows, catalog, upsolving],
  );
  const { participation, judgeSourceFilters, statusFilters, minRating, maxRating, selectedTags } = filters;
  const mode = participation === "participated" ? "upsolving" : "practice";
  useFeatureView(mode);
  const observe = useUsage();
  const launch = () => observe({ event: "problem_launched", feature: mode });
  const selectedTopics = useMemo(() => [...new Set(selectedTags.map(tag => problemTopic(tag) ?? tag))], [selectedTags]);
  const catalogTags = useMemo(() => {
    const tags = new Set<string>();
    for (const row of rows) {
      if (!judgeSourceFilters.includes(judgeSourceForLink(row.judge, row.problemLink))) continue;
      for (const tag of row.tags) tags.add(tag);
    }
    return tags;
  }, [rows, judgeSourceFilters]);
  const leetcodeTags = useMemo(() => new Set(leetcode.flatMap(row => row.tags)), [leetcode]);
  const tags = useMemo(() => {
    const names = new Set<string>();
    function addTopics(tags: Set<string>) {
      for (const tag of tags) {
        const name = problemTopic(tag);
        if (name) names.add(name);
      }
    }
    addTopics(catalogTags);
    if (judgeSourceFilters.includes("leetcode")) addTopics(leetcodeTags);
    if (judgeSourceFilters.includes("private")) {
      for (const row of privateRows)
        for (const tag of row.tags ?? []) names.add(problemTopic(tag) ?? tag);
    }
    // Keep URL selections removable while loading or switching judges.
    for (const name of selectedTopics) names.add(name);
    return [...names].sort((a, b) => compareText(a, b, locale)).map(name => ({ name }));
  }, [catalogTags, judgeSourceFilters, privateRows, leetcodeTags, selectedTopics, locale]);
  const search = useDeferredValue(filters.searchQuery).trim().toLowerCase();
  const filteredRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (participation === "all" ||
            row.inUpsolving === (participation === "participated")) &&
          judgeSourceFilters.includes(
            judgeSourceForLink(row.judge, row.problemLink),
          ) &&
          statusFilters.includes(
            row.status === "new" ? "upsolved" : row.status,
          ) &&
          (search === "" || row.searchText.includes(search)) &&
          (minRating === undefined ||
            row.rating >= minRating) &&
          (maxRating === undefined ||
            row.rating <= maxRating) &&
          matchesProblemTags(row.tags, selectedTags),
      ),
    [rows, participation, judgeSourceFilters, statusFilters, minRating, maxRating, selectedTags, search],
  );
  const [selected, setSelected] = useState<CombinedProblemRow>();
  const columns = useMemo(() => {
    const result = createUpsolvingProblemColumns<CombinedProblemRow>(
      upsolvingT, locale, onStatusChange, saving
    );
    result.splice(4, 0, {
      id: "score",
      accessorFn: row => row.practice?.score,
      header: ({ column }) => (
        <SortableHeader
          label={t("practice.label")}
          direction={column.getIsSorted()}
          onClick={() => column.toggleSorting(column.getIsSorted() !== "desc")}
        />
      ),
      cell: ({ row: { original: problem } }) => problem.practice ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={t("practice.explain", { score: Math.round(problem.practice.score), problem: problem.displayProblemName })}
          className="rounded-sm font-medium tabular-nums text-blue-300 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-blue-400"
          onClick={() => setSelected(problem)}
        >
          {Math.round(problem.practice.score)}
        </button>
      ) : <span className="text-zinc-500">—</span>,
    });
    return result;
  }, [upsolvingT, t, locale, onStatusChange, saving]);
  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting },
    onSortingChange: onSortingChange ?? setLocalSorting,
    getRowId: problemKey,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    sortDescFirst: true,
  });
  // Sort plain data so TanStack only has to construct rows for the virtual window.
  const sortedCatalog = useMemo(() => {
    const sort = sorting[0];
    if (!sort) return filteredRows;
    const { id, desc } = sort;
    if (id === "score") {
      return filteredRows.toSorted(({ practice: a }, { practice: b }) => {
        if (!a || !b) return Number(!!b) - Number(!!a);
        return (desc ? -1 : 1) * (a.score - b.score || a.fit - b.fit);
      });
    }
    if (id !== "rating" && id !== "solvePercentage" && id !== "friendSolvedCount") return filteredRows;
    return filteredRows.toSorted((a, b) => desc ? b[id] - a[id] : a[id] - b[id]);
  }, [filteredRows, sorting]);
  const unmatched = useMemo(() => {
    if (!privateRows.length || !judgeSourceFilters.includes("leetcode")) return privateRows;
    const keys = new Set(leetcode.map(row => "leetcode/" + row.slug));
    return privateRows.filter(row => !keys.has(parseProblemLink(row.link)?.key ?? ""));
  }, [privateRows, leetcode, judgeSourceFilters]);
  const visibleRows = useMemo(() => interleaveProblems(
    sortedCatalog,
    [
      ...unmatched.filter(row => matchesPrivate(row, filters, search)),
      ...filterLeetcode(leetcode, filters, search)
    ],
    sorting[0]
  ), [sortedCatalog, unmatched, leetcode, filters, search, sorting]);
  const count = visibleRows.length;
  const [privateId, setPrivateId] = useState<number>();
  const privateCells = usePrivateProblemCells(setPrivateId);
  const leetcodeCells = useLeetcodeCells(onLeetcodeStatusChange, saving);
  const current = privateId === undefined ? undefined : privateRows.find(row => row.id === privateId);
  // Bumped on reset so rating drafts clear even when the applied bound is unchanged.
  const [resetRevision, setResetRevision] = useState(0);
  const resetFilters = () => {
    setResetRevision((revision) => revision + 1);
    team?.reset();
    setFilters(defaultProblemFilters);
  };
  return (
    <Card className="overflow-hidden" onClick={event => {
      if (!event.defaultPrevented && event.target instanceof Element && event.target.closest("a[data-problem]")) launch();
    }}>
      {selected && (
        <Suspense fallback={null}>
          <PracticeScoreDialog row={selected} onClose={() => setSelected(undefined)} />
        </Suspense>
      )}
      <TableFilterBar
        searchQuery={filters.searchQuery}
        onSearchChange={(searchQuery) => patch({ searchQuery })}
        searchLabel={upsolvingT("searchLabel")}
        searchPlaceholder={upsolvingT("searchPlaceholder")}
        count={count}
        itemName={problemsT("problemCount", { count: 1 })}
        pluralItemName={problemsT("problemCount", { count: 2 })}
        onReset={resetFilters}
        actions={
          <>
            {team && <ProblemTeamFilter team={team} />}
            <Button
              type="button"
              variant="secondary"
              className="h-10"
              disabled={partial || count === 0}
              onClick={() => {
                const index = Math.floor(Math.random() * count);
                const row = visibleRows.at(index);
                if (!partial && row) {
                  launch();
                  window.open("link" in row ? row.link : row.problemLink, "_blank", "noreferrer");
                }
              }}
            >
              <Shuffle className="size-3.5" aria-hidden="true" />
              {problemsT("random")}
            </Button>
          </>
        }
      >
        <FilterField label={t("contestScope")} className="w-[13.5rem]">
          <FilterSelectMenu
            value={filters.participation}
            triggerLabel={t("filterByContestScope")}
            menuLabel={t("contestScopeOptions")}
            options={[
              { value: "all", label: t("contestScopeAll") },
              { value: "participated", label: t("contestScopeParticipated") },
              { value: "not-participated", label: t("contestScopeNotParticipated") },
            ]}
            onChange={(participation) => patch({ participation })}
          />
        </FilterField>
        <FilterField label={t("judge")} className="w-44">
          <JudgeSourceFilterDropdown
            sources={problemJudgeSourceFilters}
            selectedSources={filters.judgeSourceFilters}
            onChange={(judgeSourceFilters) => patch({ judgeSourceFilters })}
          />
        </FilterField>
        <FilterField label={t("status")} className="w-40">
          <StatusFilterDropdown
            values={filters.statusFilters}
            onChange={(statusFilters) => patch({ statusFilters })}
          />
        </FilterField>
        <FilterField label={t("tags")} className="w-64">
          <TagFilterDropdown
            tags={tags}
            selectedTags={selectedTopics}
            onChange={(selectedTags) => patch({ selectedTags })}
          />
        </FilterField>
        <RatingRangeFilter
          minRating={filters.minRating}
          maxRating={filters.maxRating}
          onMinRatingChange={(minRating) => patch({ minRating })}
          onMaxRatingChange={(maxRating) => patch({ maxRating })}
          resetKey={resetRevision}
        />
      </TableFilterBar>
      {current && <PrivateDialog key={current.id} row={current} close={() => setPrivateId(undefined)} />}
      {visibleRows.length > 0 ? (
        <VirtualGridTable
          rows={visibleRows}
          estimateSize={62}
          getRowKey={row => "slug" in row ? "leetcode:" + row.slug : "link" in row ? "private:" + row.id : problemKey(row)}
          gridTemplateColumns={`2.75rem minmax(16rem, 1fr) 4rem 8rem 5rem 5rem 6.5rem 5.5rem 5.5rem`}
          minWidthClassName="min-w-[1120px]"
          headerGroups={table
            .getHeaderGroups()
            .map((group) =>
              group.headers.map((header) =>
                flexRender(header.column.columnDef.header, header.getContext()),
              ),
            )}
          renderCells={(row, index) => "slug" in row ? leetcodeCells(row) : "link" in row ? privateCells(row) :
            createRow(table, problemKey(row), row, index, 0)
              .getVisibleCells()
              .map((cell) =>
                flexRender(cell.column.columnDef.cell, cell.getContext()),
              )
          }
        />
      ) : (
        <p
          role="status"
          className="border-t border-zinc-800 px-5 py-12 text-sm text-zinc-500"
        >
          {partial ? t("loading") : problemsT("noMatch")}
        </p>
      )}
    </Card>
  );
}

