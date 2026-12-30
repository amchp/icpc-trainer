import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn } from "@tanstack/react-table";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
import { AddProblem, usePrivateProblems } from "./PrivateProblems.js";
import { PrivateTagOptions } from "./PrivateTagPicker.js";
import { ProblemsTable } from "./ProblemsTable.js";
import { useProblemSnapshot } from "./useProblemSnapshot.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import type { ProblemFilters } from "./trainingFilters.js";

export function ProblemsPage({
  filters,
  onFiltersChange,
}: {
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
} = {}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { hasConnectedJudge, status } = useConnectedJudges();
  const personal = usePrivateProblems();
  const { query, rows, catalog, upsolving, mutation } = useProblemSnapshot();
  // The snapshot already contains the complete Codeforces tag dictionary.
  const tagOptions = useMemo(() => [
    ...(query.data?.catalog.tags ?? catalog?.tags.map(tag => tag.name) ?? []),
    ...personal.rows.flatMap(row => row.tags ?? [])
  ], [query.data?.catalog.tags, catalog?.tags, personal.rows]);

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
          <AddProblem rows={personal.rows} filters={filters} />
        </section>
        <TrainingQueryNotice query={{ ...personal.query, isPartial: false }} label={t("private.mine")} />
        {status === "ready" &&
        !hasConnectedJudge &&
        filters?.participation === "participated" ? (
          <ConnectJudgePrompt feature="upsolving" className="mb-4" />
        ) : null}
        <TrainingQueryNotice query={{ ...query, isPartial: !rows }} label={t("problemsTitle")} />
        {!rows && !catalog && !upsolving && query.isLoading ? (
          <Card className="p-5">
            <Skeleton className="h-80" />
          </Card>
        ) : (
          <ProblemsTable
            privateRows={personal.rows}
            snapshotRows={rows}
            catalog={catalog}
            upsolving={upsolving?.rows ?? []}
            filters={filters}
            onFiltersChange={onFiltersChange}
            partial={!rows}
            saving={mutation.isPending}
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
