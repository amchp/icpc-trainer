import type { UpsolvingProblemRow, UpsolvingProblemStatus } from "@icpc-trainer/api";
import type { AppLocale, UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import { type ColumnDef } from "@tanstack/react-table";
import type { TFunction } from "i18next";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { JudgeDisplay, judgeSearchText } from "./JudgeDisplay.js";
import { formatNumber, formatPercent } from "./i18n/format.js";
import { cn } from "./lib.js";
import { i18n } from "./i18n/i18n.js";
import { UpsolvingProblemActions } from "./UpsolvingProblemActions.js";

export const upsolvingStatusFilterOptions = ["upsolved", "in_progress", "attempted", "review_later", "solved"] as const satisfies readonly UpsolvingProblemStatus[];
export type UpsolvingStatusFilter = typeof upsolvingStatusFilterOptions[number];
export const defaultUpsolvingStatusFilters: readonly UpsolvingStatusFilter[] = ["upsolved", "in_progress", "attempted", "review_later"];

export const problemKey = (
  row: Pick<UpsolvingProblemRow, "judge" | "problemJudgeId">,
): string => `${row.judge}:${row.problemJudgeId}`;

export type SearchableUpsolvingProblemRow = UpsolvingProblemRow & {
  readonly displayProblemName: string;
  readonly searchText: string;
  readonly statusLocked?: boolean;
};

export const tableGridTemplateColumns =
  "2.75rem minmax(14rem, 1fr) 4.5rem 8.25rem 5.5rem 6rem 6rem 6rem";

const statusTextClassNames: Record<UpsolvingProblemStatus, string> = {
  new: "text-blue-300",
  upsolved: "text-violet-300",
  attempted: "text-amber-300",
  review_later: "text-sky-300",
  in_progress: "text-blue-300",
  solved: "text-emerald-300"
};

// Codeforces rank colours, so ratings read the way competitors already know them.
export const ratingClassName = (rating: number): string =>
  rating >= 2400 ? "text-red-400"
    : rating >= 2100 ? "text-orange-300"
    : rating >= 1900 ? "text-violet-300"
    : rating >= 1600 ? "text-blue-300"
    : rating >= 1400 ? "text-cyan-300"
    : rating >= 1200 ? "text-green-400"
    : "text-zinc-400";

const problemLetterPattern = /^[A-Z][0-9]?\.\s+/;

const problemLetterFromJudgeId = (row: UpsolvingProblemRow): string | null => {
  const match = row.problemJudgeId.match(/([A-Z][0-9]?)$/);
  return match?.[1] ?? null;
};

const displayProblemName = (row: UpsolvingProblemRow): string => {
  if (problemLetterPattern.test(row.problemName)) {
    return row.problemName;
  }

  const letter = problemLetterFromJudgeId(row);
  return letter ? `${letter}. ${row.problemName}` : row.problemName;
};

export const toSearchableUpsolvingProblemRow = (
  row: UpsolvingProblemRow
): SearchableUpsolvingProblemRow => {
  const name = displayProblemName(row);
  return {
    ...row,
    displayProblemName: name,
    searchText: [name, row.problemJudgeId, row.contestName, judgeSearchText(row.judge)].join(" ").toLowerCase()
  };
};

export function ProblemStatus({ status, t }: { status: UpsolvingProblemStatus; t: TFunction<"upsolving"> }) {
  const label = status === "review_later" ? t("status.reviewLater")
    : status === "in_progress" ? t("status.inProgress")
    : status === "attempted" ? t("status.attempted")
    : status === "solved" ? t("status.solved") : t("status.new");
  return <span className={cn("text-xs font-medium", statusTextClassNames[status])}>{label}</span>;
}

export function SolvePercentage({ value, locale, title }: {
  value: number | null;
  locale: AppLocale;
  title?: string;
}) {
  if (value === null) return <span className="text-zinc-600" title={title}>—</span>;
  return (
    <div className="flex flex-col gap-1" title={title}>
      <span className="tabular-nums text-zinc-300">{formatPercent(value, locale)}</span>
      <span aria-hidden="true" className="h-1 w-12 overflow-hidden rounded-full bg-zinc-800">
        <span
          className="block h-full rounded-full bg-zinc-500"
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </span>
    </div>
  );
}

export const createUpsolvingProblemColumns = <TRow extends SearchableUpsolvingProblemRow = SearchableUpsolvingProblemRow,>(
  t: TFunction<"upsolving">,
  locale: AppLocale,
  onStatusChange?: (row: UpsolvingProblemRow, status: UpsolvingManualProblemStatus | null) => void,
  saving = false,
  journalAction?: (row: TRow) => React.ReactNode
): Array<ColumnDef<TRow>> => [
  {
    accessorKey: "displayProblemName",
    header: t("columns.problem"),
    cell: ({ row }) => (
      <div className="min-w-0 whitespace-normal">
        <a
          className="whitespace-normal break-words font-medium text-zinc-100 underline-offset-2 transition-colors hover:text-blue-300 hover:underline"
          href={row.original.problemLink}
          target="_blank"
          rel="noreferrer"
        >
          {row.original.displayProblemName}
        </a>
        <p className="mt-0.5 truncate text-xs text-zinc-500" title={row.original.contestName}>
          {row.original.contestName}
        </p>
      </div>
    )
  },
  {
    accessorKey: "judge",
    header: t("columns.judge"),
    cell: ({ row }) => (
      <JudgeDisplay judge={row.original.judge} />
    )
  },
  {
    accessorKey: "status",
    header: t("columns.status"),
    cell: ({ row }) => <ProblemStatus status={row.original.status} t={t} />
  },
  {
    accessorKey: "rating",
    header: ({ column }) => (
      <SortableHeader
        label={t("columns.rating")}
        direction={column.getIsSorted()}
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      />
    ),
    cell: ({ row }) => (
      <span className={cn("font-medium tabular-nums", ratingClassName(row.original.rating))}>
        {formatNumber(row.original.rating, locale)}
      </span>
    )
  },
  {
    accessorKey: "solvePercentage",
    header: ({ column }) => (
      <SortableHeader
        label={t("columns.solve")}
        direction={column.getIsSorted()}
        onClick={() => column.toggleSorting(column.getIsSorted() !== "desc")}
      />
    ),
    cell: ({ row }) => (
      <SolvePercentage value={row.original.solvePercentage} locale={locale} />
    )
  },
  {
    accessorKey: "friendSolvedCount",
    header: ({ column }) => (
      <SortableHeader
        label={t("columns.friends")}
        direction={column.getIsSorted()}
        onClick={() => column.toggleSorting(column.getIsSorted() !== "desc")}
      />
    ),
    cell: ({ row }) => (
      <span className={cn("tabular-nums", row.original.friendSolvedCount === 0 ? "text-zinc-600" : "text-zinc-200")}>
        {formatNumber(row.original.friendSolvedCount, locale)}
      </span>
    )
  },
  {
    id: "actions",
    header: t("columns.actions"),
    cell: ({ row }) => {
      if (row.original.status === "solved" && journalAction) return journalAction(row.original);
      return onStatusChange && !row.original.statusLocked ? (
        <UpsolvingProblemActions problem={row.original} saving={saving} onChange={onStatusChange} />
      ) : null;
    }
  }
];

export function SortableHeader({
  label,
  direction,
  onClick
}: {
  readonly label: string;
  readonly direction: false | "asc" | "desc";
  readonly onClick: () => void;
}): React.JSX.Element {
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  const directionLabel =
    direction === "asc" ? i18n.t("table.ascending") : direction === "desc" ? i18n.t("table.descending") : i18n.t("table.unsorted");

  return (
    <button
      type="button"
      aria-label={`${label}, ${directionLabel}`}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm text-[11px] font-medium uppercase tracking-wide text-zinc-500 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      onClick={onClick}
    >
      {label}
      <Icon
        className={direction ? "size-3.5 text-blue-300" : "size-3.5"}
        aria-hidden="true"
      />
    </button>
  );
}
