import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
import { ProblemsTable } from "./ProblemsTable.js";
import { problemCatalogQuery, upsolvingProblemsQuery } from "./problemQueries.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import type { ProblemFilters } from "./trainingFilters.js";
import { useProgressiveQuery } from "./useProgressiveQuery.js";
import { useProblemStatusMutation } from "./useProblemStatusMutation.js";

export function ProblemsPage({
  filters,
  onFiltersChange,
}: {
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
} = {}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { hasConnectedJudge, status } = useConnectedJudges();
  const catalog = useProgressiveQuery(problemCatalogQuery);
  const upsolving = useProgressiveQuery(upsolvingProblemsQuery);
  const mutation = useProblemStatusMutation();
  return (
    <main className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8">
      <section className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("problemsTitle")}
        </h1>
        <p className="mt-1 text-sm text-zinc-500">{t("problemsSubtitle")}</p>
      </section>
      {status === "ready" &&
      !hasConnectedJudge &&
      filters?.participation === "participated" ? (
        <ConnectJudgePrompt feature="upsolving" className="mb-4" />
      ) : null}
      <TrainingQueryNotice query={catalog} label={t("problemViews.catalog")} />
      <TrainingQueryNotice
        query={upsolving}
        label={t("problemViews.upsolving")}
      />
      {catalog.isLoading && upsolving.isLoading ? (
        <Card className="p-5">
          <Skeleton className="h-80" />
        </Card>
      ) : (
        <ProblemsTable
          catalog={catalog.data}
          upsolving={upsolving.data?.rows ?? []}
          filters={filters}
          onFiltersChange={onFiltersChange}
          partial={catalog.isPartial || upsolving.isPartial}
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
  );
}
