import { useLeetcodeProblems } from "./LeetcodeCatalog.js";
import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn, SortingState } from "@tanstack/react-table";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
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
  const { query, rows, catalog, upsolving, mutation } = useProblemSnapshot();
  const team = useProblemTeam();
  const visibleRows = useMemo(() => rows && team.combined ? applyTeam(rows, team.combined) : rows, [rows, team.combined]);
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
          <div className="col-start-2 row-start-1 sm:row-span-2">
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
        {!rows && !catalog && !upsolving && query.isLoading ? (
          <Card className="p-5">
            <Skeleton className="h-80" />
          </Card>
        ) : (
          <ProblemsTable
            team={team}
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
                feature: filters?.participation === "participated" ? "upsolving" : "practice",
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
