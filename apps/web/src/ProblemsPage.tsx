import { useLeetcodeProblems } from "./LeetcodeCatalog.js";
import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn, SortingState } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { trpc } from "./trpc.js";
import { Card, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
import { AddProblem, usePrivateProblems } from "./PrivateProblems.js";
import { PrivateTagOptions } from "./PrivateTagField.js";
import { applyTeam } from "./problemTeam.js";
import { useProblemTeam } from "./ProblemTeamFilter.js";
import { ProblemsTable } from "./ProblemsTable.js";
import { useProblemSnapshot } from "./useProblemSnapshot.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import type { ProblemFilters } from "./trainingFilters.js";

const journalIds = (ids: number[]) => new Set(ids);

export function ProblemsPage({
  filters,
  onFiltersChange,
  sorting,
  onSortingChange,
}: {
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
  readonly sorting?: SortingState;
  readonly onSortingChange?: OnChangeFn<SortingState>;
} = {}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { hasConnectedJudge, status } = useConnectedJudges();
  const personal = usePrivateProblems();
  const lc = useLeetcodeProblems();
  const showLeetcode = !filters || filters.judgeSourceFilters.includes("leetcode");
  const leetcodeQueries = [lc.catalog, lc.progress, lc.imports, lc.reviews, lc.topics];
  const judgeError = leetcodeQueries.find(source => source.isError);
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
  const { query, rows, catalog, upsolving, mutation } = useProblemSnapshot();
  const team = useProblemTeam();
  const visibleRows = useMemo(() => rows && team.combined ? applyTeam(rows, team.combined) : rows, [rows, team.combined]);
  const showCompleted = filters?.statusFilters.includes("solved") ?? false;
  const journal = useQuery({
    queryKey: queryKeys.journal,
    enabled: showCompleted,
    select: journalIds,
    queryFn: ({ signal }) => trpc.problemJournal.index.query(undefined, { signal }),
    staleTime: trainingStaleTime,
    retry: false
  });
  const dates = useQuery({
    queryKey: queryKeys.firstSolves,
    queryFn: ({ signal }) => trpc.problemJournal.firstSolves.query(undefined, { signal }),
    enabled: showCompleted && !team.combined,
    staleTime: trainingStaleTime,
    retry: false
  });
  // The snapshot already contains the complete Codeforces tag dictionary.
  const tagOptions = useMemo(() => query.data?.catalog.tags ?? catalog?.tags.map(tag => tag.name) ?? [],
    [query.data?.catalog.tags, catalog?.tags]);

  return (
    <PrivateTagOptions value={tagOptions}>
      <main className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8">
        <section className="mb-6 grid grid-cols-[1fr_auto] items-center gap-x-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("problemsTitle")}
          </h1>
          <p className="col-span-2 row-start-2 mt-1 text-sm text-zinc-500 sm:col-span-1">
            {t("problemsSubtitle")}
          </p>
          <div ref={setHeaderActions}
            className="col-start-2 row-start-1 flex items-center gap-2 sm:row-span-2 max-sm:has-[>button+button]:col-span-full max-sm:has-[>button+button]:row-start-3 max-sm:has-[>button+button]:mt-3">
            <AddProblem rows={personal.rows} filters={filters} />
          </div>
        </section>
        {showLeetcode && judgeError &&
          <TrainingQueryNotice query={{ ...judgeError, isPartial: false }} label={t("problemsTitle")} />}
        <TrainingQueryNotice query={{ ...personal.query, isPartial: false }} label={t("private.mine")} />
        {status === "ready" &&
        !hasConnectedJudge &&
        filters?.participation === "participated" ? (
          <ConnectJudgePrompt feature="upsolving" className="mb-4" />
        ) : null}
        <TrainingQueryNotice query={{ ...query, isPartial: !rows }} label={t("problemsTitle")} />
        {team.combined && team.query.isError && <TrainingQueryNotice query={{ ...team.query, isPartial: false }} label={t("team.label")} />}
        {showCompleted && <TrainingQueryNotice query={{ ...journal, isPartial: false }} label={t("journal.title")} />}
        {dates.isEnabled && <TrainingQueryNotice query={{ ...dates, isPartial: false }} label={t("journal.date")} />}
        {!rows && !catalog && !upsolving && query.isLoading ? (
          <Card className="p-5">
            <Skeleton className="h-80" />
          </Card>
        ) : (
          <ProblemsTable
            team={team}
            headerActions={headerActions}
            journal={showCompleted ? journal.data : undefined}
            firstSolves={team.combined?.firstSolves ?? dates.data}
            privateRows={personal.rows}
            leetcode={lc.rows}
            onLeetcodeStatusChange={lc.reviews.data && lc.imports.data && lc.progress.isSuccess ? lc.mutation.mutate : undefined}
            snapshotRows={visibleRows}
            catalog={catalog}
            upsolving={upsolving?.rows ?? []}
            filters={filters}
            onFiltersChange={onFiltersChange}
            sorting={sorting}
            onSortingChange={onSortingChange}
            partial={!rows || (showLeetcode && leetcodeQueries.some(source => source.isLoading))}
            saving={mutation.isPending || lc.mutation.isPending}
            onStatusChange={(row, status) =>
              mutation.mutate({
                judge: judgeFromProvider(row.judge),
                problemJudgeId: row.problemJudgeId,
                status,
              })
            }
          />
        )}
      </main>
    </PrivateTagOptions>
  );
}
