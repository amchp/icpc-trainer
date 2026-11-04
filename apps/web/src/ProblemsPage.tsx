import { useMutation, useQueryClient } from "@tanstack/react-query";
import { judgeFromProvider } from "@icpc-trainer/shared";
import type { OnChangeFn } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
import { localizedErrorMessage } from "./i18n/localizedMessage.js";
import { ProblemsTable } from "./ProblemsTable.js";
import { queryKeys } from "./queryKeys.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import type { ProblemFilters } from "./trainingFilters.js";
import { trpc } from "./trpc.js";
import { useProgressiveQuery } from "./useProgressiveQuery.js";
import { useToaster } from "./Toaster.js";

export function ProblemsPage({
  filters,
  onFiltersChange,
}: {
  readonly filters?: ProblemFilters;
  readonly onFiltersChange?: OnChangeFn<ProblemFilters>;
} = {}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { t: upsolvingT } = useTranslation("upsolving");
  const queryClient = useQueryClient();
  const toaster = useToaster();
  const { hasConnectedJudge, status } = useConnectedJudges();
  const catalog = useProgressiveQuery({
    queryKey: queryKeys.findProblemsOverview,
    queryFn: (input) => trpc.findProblems.overview.query(input),
  });
  const upsolving = useProgressiveQuery({
    queryKey: queryKeys.upsolvingOverview,
    queryFn: (input) => trpc.upsolving.overview.query(input),
  });
  const mutation = useMutation({
    mutationFn: (
      input: Parameters<typeof trpc.upsolving.setProblemStatus.mutate>[0],
    ) => trpc.upsolving.setProblemStatus.mutate(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.upsolvingOverview,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.findProblemsOverview,
        }),
      ]),
    onError: (error) =>
      toaster.error({
        title: upsolvingT("saveStatusError"),
        description: localizedErrorMessage(error),
      }),
  });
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
