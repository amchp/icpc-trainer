import type {
  FindProblemsOverview,
  UpsolvingProblemRow,
} from "@icpc-trainer/api";
import type { UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import {
  createRow,
  flexRender,
  getCoreRowModel,
  useReactTable,
  type OnChangeFn,
  type SortingState,
} from "@tanstack/react-table";
import { Shuffle } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from "./components/ui.js";
import { RatingRangeFilter } from "./RatingRangeFilter.js";
import {
  combineProblems,
  problemKey,
  type CombinedProblemRow,
} from "./combinedTrainingModel.js";
import { TagFilterDropdown } from "./FindProblemsTableFilters.js";
import {
  JudgeSourceFilterDropdown,
  judgeSourceForLink,
} from "./JudgeSourceFilter.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { compareText } from "./i18n/format.js";
import { FilterSelectMenu } from "./FilterSelectMenu.js";
import { TableFilterBar, FilterField } from "./TableFilterBar.js";
import {
  defaultProblemFilters,
  type ProblemFilters,
} from "./trainingFilters.js";
import { createUpsolvingProblemColumns } from "./upsolvingProblemTableModel.js";
import { StatusFilterDropdown } from "./UpsolvingProblemTableFilters.js";
import { VirtualGridTable } from "./VirtualGridTable.js";

export function ProblemsTable({
  catalog,
  snapshotRows,
  upsolving,
  filters: controlledFilters,
  onFiltersChange,
  partial = false,
  onStatusChange,
  saving = false,
}: {
  readonly catalog?: FindProblemsOverview;
  readonly snapshotRows?: CombinedProblemRow[];
  readonly upsolving: readonly UpsolvingProblemRow[];
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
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
  const [sorting, setSorting] = useState<SortingState>([
    { id: "rating", desc: false },
  ]);
  const rows = useMemo(
    () => snapshotRows ?? combineProblems(catalog?.rows ?? [], upsolving),
    [snapshotRows, catalog, upsolving],
  );
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows)
      for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    // Preserve saved tags while either dataset is still loading.
    for (const tag of filters.selectedTags)
      if (!counts.has(tag)) counts.set(tag, 0);
    return [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => compareText(a.name, b.name, locale));
  }, [rows, filters.selectedTags, locale]);
  const search = useDeferredValue(filters.searchQuery).trim().toLowerCase();
  const { participation, judgeSourceFilters, statusFilters, minRating, maxRating, selectedTags } = filters;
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
          (selectedTags.length === 0 ||
            row.tags.some((tag) => selectedTags.includes(tag))),
      ),
    [rows, participation, judgeSourceFilters, statusFilters, minRating, maxRating, selectedTags, search],
  );
  const columns = useMemo(() => {
    return createUpsolvingProblemColumns<CombinedProblemRow>(
      upsolvingT,
      locale,
      onStatusChange,
      saving,
    );
  }, [upsolvingT, problemsT, locale, onStatusChange, saving]);
  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: problemKey,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    sortDescFirst: true,
  });
  // Sort plain data so TanStack only has to construct rows for the virtual window.
  const visibleRows = useMemo(() => {
    const sort = sorting[0];
    if (!sort) return filteredRows;
    const { id, desc } = sort;
    if (id !== "rating" && id !== "solvePercentage" && id !== "friendSolvedCount") return filteredRows;
    return filteredRows.toSorted((a, b) => desc ? b[id] - a[id] : a[id] - b[id]);
  }, [filteredRows, sorting]);
  // Bumped on reset so rating drafts clear even when the applied bound is unchanged.
  const [resetRevision, setResetRevision] = useState(0);
  const resetFilters = () => {
    setResetRevision((revision) => revision + 1);
    setFilters(defaultProblemFilters);
  };
  return (
    <Card className="overflow-hidden">
      <TableFilterBar
        searchQuery={filters.searchQuery}
        onSearchChange={(searchQuery) => patch({ searchQuery })}
        searchLabel={upsolvingT("searchLabel")}
        searchPlaceholder={upsolvingT("searchPlaceholder")}
        count={visibleRows.length}
        itemName={problemsT("problemCount", { count: 1 })}
        pluralItemName={problemsT("problemCount", { count: 2 })}
        onReset={resetFilters}
        actions={
          <Button
            type="button"
            variant="secondary"
            className="h-10"
            disabled={partial || visibleRows.length === 0}
            onClick={() => {
              const row = visibleRows[Math.floor(Math.random() * visibleRows.length)];
              if (!partial && row)
                window.open(row.problemLink, "_blank", "noreferrer");
            }}
          >
            <Shuffle className="size-3.5" aria-hidden="true" />
            {problemsT("random")}
          </Button>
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
        <FilterField label={t("tags")} className="w-36">
          <TagFilterDropdown
            tags={tags}
            selectedTags={filters.selectedTags}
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
      {visibleRows.length > 0 ? (
        <VirtualGridTable
          rows={visibleRows}
          estimateSize={62}
          getRowKey={problemKey}
          gridTemplateColumns="2.75rem minmax(16rem, 1fr) 4rem 8rem 5rem 6.5rem 5.5rem 5.5rem"
          minWidthClassName="min-w-[1040px]"
          headerGroups={table
            .getHeaderGroups()
            .map((group) =>
              group.headers.map((header) =>
                flexRender(header.column.columnDef.header, header.getContext()),
              ),
            )}
          renderCells={(row, index) =>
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

