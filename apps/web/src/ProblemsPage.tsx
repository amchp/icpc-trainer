import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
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
  const { query, rows, catalog, upsolving, mutation } = useProblemSnapshot();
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
      <TrainingQueryNotice query={{ ...query, isPartial: !rows }} label={t("problemsTitle")} />
      {!rows && !catalog && !upsolving && query.isLoading ? (
        <Card className="p-5">
          <Skeleton className="h-80" />
        </Card>
      ) : (
        <ProblemsTable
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
  );
}
