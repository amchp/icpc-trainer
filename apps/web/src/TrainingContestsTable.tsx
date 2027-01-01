import { useUsage } from "./usage.js";
import type { ContestFinderRow, UpsolvingContestRow } from "@icpc-trainer/api";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type OnChangeFn,
  type SortingState,
} from "@tanstack/react-table";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ArrowUpDown, History } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FilterSelectMenu } from "./FilterSelectMenu.js";
import { Card } from "./components/ui.js";
import {
  combineContests,
  type CombinedContestRow,
} from "./combinedTrainingModel.js";
import { JudgeDisplay } from "./JudgeDisplay.js";
import {
  JudgeSourceFilterDropdown,
  defaultJudgeSourceFilters,
  judgeSourceFor,
} from "./JudgeSourceFilter.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { compareText, formatNumber } from "./i18n/format.js";
import { TableFilterBar, FilterField } from "./TableFilterBar.js";
import { durationLimits, type ContestFilters } from "./trainingFilters.js";
import { VirtualGridTable } from "./VirtualGridTable.js";

function formatDuration(seconds: number | null) {
  if (!seconds || seconds <= 0) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  return [hours && `${hours}h`, minutes && `${minutes}m`, rest && `${rest}s`].filter(Boolean).join(" ");
}

export const defaultContestFilters: ContestFilters = {
  searchQuery: "",
  judgeSourceFilters: defaultJudgeSourceFilters,
  participation: "all",
};
export function TrainingContestsTable({
  finder,
  simulated,
  filters: controlledFilters,
  onFiltersChange,
  partial = false,
}: {
  readonly finder: readonly ContestFinderRow[];
  readonly simulated: readonly UpsolvingContestRow[];
  readonly filters?: ContestFilters;
  readonly onFiltersChange?: OnChangeFn<ContestFilters>;
  readonly partial?: boolean;
}): React.JSX.Element {
  const observe = useUsage();
  const { t } = useTranslation("training");
  const { t: contestsT } = useTranslation("contests");
  const { t: finderT } = useTranslation("contestFinder");
  const { t: commonT } = useTranslation("common");
  const { locale } = useLocale();
  const [localFilters, setLocalFilters] = useState(defaultContestFilters);
  const filters = controlledFilters ?? localFilters;
  const setFilters = onFiltersChange ?? setLocalFilters;
  const patch = (next: Partial<ContestFilters>) =>
    setFilters((current) => ({ ...current, ...next }));
  const [sorting, setSorting] = useState<SortingState>([
    { id: "friendCount", desc: true },
  ]);
  const rows = useMemo(
    () => combineContests(finder, simulated),
    [finder, simulated],
  );
  const search = useDeferredValue(filters.searchQuery).trim().toLowerCase();
  const { participation, judgeSourceFilters, duration } = filters;
  const maxSeconds = duration && durationLimits[duration];
  const filteredRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (participation === "all" ||
            row.simulated === (participation === "participated")) &&
          (maxSeconds === undefined || (row.durationSeconds != null && row.durationSeconds > 0 && row.durationSeconds <= maxSeconds)) &&
          judgeSourceFilters.includes(judgeSourceFor(row)) &&
          (search === "" || row.searchText.includes(search)),
      ),
    [rows, participation, maxSeconds, judgeSourceFilters, search],
  );
  const showHistory = filteredRows.some((row) => row.simulated);
  const columns = useMemo<Array<ColumnDef<CombinedContestRow>>>(
    () => [
      {
        accessorKey: "name",
        header: contestsT("columns.contest"),
        sortingFn: (a, b) =>
          compareText(a.original.name, b.original.name, locale),
        cell: ({ row: { original } }) => (
          <a
            onClick={() => observe({ event: "contest_selected" })}
            href={original.link}
            target="_blank"
            rel="noreferrer"
            className="break-words font-medium text-zinc-100 underline-offset-2 transition-colors hover:text-blue-300 hover:underline"
          >
            {original.name}
          </a>
        ),
      },
      {
        accessorKey: "durationSeconds",
        header: t("duration"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs tabular-nums">{formatDuration(row.original.durationSeconds)}</span>
        ),
      },
      {
        accessorKey: "judge",
        header: contestsT("columns.judge"),
        cell: ({ row }) => <JudgeDisplay judge={row.original.judge} />,
      },
      {
        accessorKey: "simulated",
        header: t("status"),
        cell: ({ row }) => (
          <span
            className={`text-xs font-medium ${row.original.simulated ? "text-emerald-300" : "text-zinc-400"}`}
          >
            {t(row.original.simulated ? "simulated" : "unsimulated")}
          </span>
        ),
      },
      {
        accessorKey: "solvedCount",
        sortUndefined: "last",
        accessorFn: (row) => row.solvedCount ?? undefined,
        header: ({ column }) => (
          <ContestSort
            column={column}
            label={contestsT("columns.solved")}
            directionLabel={commonT(
              column.getIsSorted() === "asc"
                ? "table.ascending"
                : column.getIsSorted() === "desc"
                  ? "table.descending"
                  : "table.unsorted",
            )}
          />
        ),
        cell: ({ row }) =>
          row.original.problemCount === null ? (
            <span className="text-zinc-600">—</span>
          ) : (
            <div className="space-y-2">
              <span className="text-xs tabular-nums">
                {formatNumber(row.original.solvedCount ?? 0, locale)} /{" "}
                {formatNumber(row.original.problemCount, locale)}
              </span>
              <div className="h-1 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-400/70"
                  style={{
                    width: `${row.original.problemCount === 0 ? 0 : Math.min(100, ((row.original.solvedCount ?? 0) / row.original.problemCount) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ),
      },
      {
        accessorKey: "friendCount",
        accessorFn: (row) => row.friendCount ?? undefined,
        sortUndefined: "last",
        header: ({ column }) => (
          <ContestSort
            column={column}
            label={finderT("columns.friends")}
            directionLabel={commonT(
              column.getIsSorted() === "asc"
                ? "table.ascending"
                : column.getIsSorted() === "desc"
                  ? "table.descending"
                  : "table.unsorted",
            )}
          />
        ),
        cell: ({ row }) => (
          <div>
            <span className="tabular-nums">
              {row.original.friendCount === null
                ? "—"
                : formatNumber(row.original.friendCount, locale)}
            </span>
            {row.original.handles.length > 0 ? (
              <p className="mt-0.5 truncate text-xs text-zinc-500" title={row.original.handles.join(", ")}>
                {row.original.handles.join(", ")}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "history",
        header: contestsT("columns.actions"),
        cell: ({ row: { original } }) => {
          if (!original.simulated) return null;
          const label = contestsT("openHistory", { name: original.name });
          return (
            <Link
              onClick={() => observe({ event: "contest_selected" })}
              to="/contests/$judge/$judgeId"
              params={{ judge: original.judge, judgeId: original.judgeId }}
              aria-label={label}
              title={label}
              className="-my-1 ml-auto flex size-10 items-center justify-center rounded-md text-blue-300 hover:bg-zinc-800 hover:text-blue-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            >
              <History className="size-4" aria-hidden="true" />
            </Link>
          );
        },
      },
    ],
    [t, contestsT, finderT, commonT, locale, observe],
  );
  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting, columnVisibility: { history: showHistory } },
    onSortingChange: setSorting,
    getRowId: (row) => row.key,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const visibleRows = table.getRowModel().rows;
  const resetFilters = () => setFilters(defaultContestFilters);
  return (
    <Card className="overflow-hidden">
      <TableFilterBar
        searchQuery={filters.searchQuery}
        onSearchChange={(searchQuery) => patch({ searchQuery })}
        searchLabel={contestsT("searchLabel")}
        searchPlaceholder={t("contestSearchPlaceholder")}
        count={visibleRows.length}
        itemName={contestsT("contestCount", { count: 1 })}
        pluralItemName={contestsT("contestCount", { count: 2 })}
        onReset={resetFilters}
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
        <FilterField label={t("duration")} className="w-48">
          <FilterSelectMenu
            value={duration ?? "any"}
            triggerLabel={t("filterByDuration")}
            menuLabel={t("duration")}
            options={[
              { value: "any", label: t("anyDuration") },
              ...Object.keys(durationLimits).map((duration) => ({
                value: duration as keyof typeof durationLimits,
                label: t("upToDuration", { duration }),
              })),
            ]}
            onChange={(value) => patch({ duration: value === "any" ? undefined : value })}
          />
        </FilterField>
      </TableFilterBar>
      {visibleRows.length ? (
        <VirtualGridTable
          rows={visibleRows}
          estimateSize={58}
          getRowKey={(row) => row.id}
          gridTemplateColumns={`2.75rem minmax(0, 1fr) 6.5rem 5rem 8rem 6rem minmax(9rem, 18%)${showHistory ? " 5.5rem" : ""}`}
          minWidthClassName={showHistory ? "min-w-[54rem] sm:min-w-[60rem]" : "min-w-[52rem]"}
          headerGroups={table
            .getHeaderGroups()
            .map((group) =>
              group.headers.map((header) =>
                flexRender(header.column.columnDef.header, header.getContext()),
              ),
            )}
          renderCells={(row) =>
            row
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
          {partial ? t("loading") : contestsT("noMatch")}
        </p>
      )}
    </Card>
  );
}
function ContestSort({
  column,
  label,
  directionLabel,
}: {
  readonly column: Column<CombinedContestRow>;
  readonly label: string;
  readonly directionLabel: string;
}): React.JSX.Element {
  const direction = column.getIsSorted();
  const Icon =
    direction === "asc"
      ? ArrowUp
      : direction === "desc"
        ? ArrowDown
        : ArrowUpDown;
  return (
    <button
      type="button"
      aria-label={`${label}, ${directionLabel}`}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm text-[11px] font-medium uppercase tracking-wide text-zinc-500 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      onClick={() => column.toggleSorting(direction !== "desc")}
    >
      {label}
      <Icon className={direction ? "size-3.5 text-blue-300" : "size-3.5"} aria-hidden="true" />
    </button>
  );
}
