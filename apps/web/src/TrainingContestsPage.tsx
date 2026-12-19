import { Link } from "@tanstack/react-router";
import type { OnChangeFn } from "@tanstack/react-table";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { appPaths } from "./appNavigation.js";
import { Card, Skeleton } from "./components/ui.js";
import { normalizeContestFinderRows } from "./contestFinderModel.js";
import { FriendSubmissionSyncPanel } from "./FriendSubmissionSyncPanel.js";
import { queryKeys } from "./queryKeys.js";
import { TrainingContestsTable } from "./TrainingContestsTable.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import type { ContestFilters } from "./trainingFilters.js";
import { trpc } from "./trpc.js";
import { useFriendSubmissionSync } from "./useFriendSubmissionSync.js";
import { useSimulatedContests } from "./useSimulatedContests.js";
import { useProgressiveQuery } from "./useProgressiveQuery.js";

export function TrainingContestsPage({
  filters,
  onFiltersChange,
}: {
  readonly filters?: ContestFilters;
  readonly onFiltersChange?: OnChangeFn<ContestFilters>;
} = {}): React.JSX.Element {
  const { t } = useTranslation("training");
  const finder = useProgressiveQuery({
    queryKey: queryKeys.contestFinderOverview,
    queryFn: (input) => trpc.contestFinder.overview.query(input),
  });
  const simulated = useSimulatedContests();
  const sync = useFriendSubmissionSync();
  const contests = useMemo(() => normalizeContestFinderRows(finder.data?.contests), [finder.data?.contests]);
  return (
    <main className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8">
      <section className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("contestsTitle")}
        </h1>
        <p className="mt-1 text-sm text-zinc-500">{t("contestsSubtitle")}</p>
      </section>
      <FriendSubmissionSyncPanel states={sync.states} />
      <TrainingQueryNotice
        query={finder}
        label={t("contestViews.unsimulated")}
      />
      <TrainingQueryNotice
        query={simulated}
        label={t("contestViews.simulated")}
      />
      {!finder.isPartial &&
      !finder.error &&
      finder.data?.contests.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-500">
          {t("friendsHint")}{" "}
          <Link to={appPaths.friends} className="text-blue-300 hover:underline">
            {t("manageFriends")}
          </Link>
        </p>
      ) : null}
      {finder.isLoading && simulated.isLoading ? (
        <Card className="p-5">
          <Skeleton className="h-80" />
        </Card>
      ) : (
        <TrainingContestsTable
          finder={contests}
          simulated={simulated.data?.contests ?? []}
          filters={filters}
          onFiltersChange={onFiltersChange}
          partial={finder.isPartial || simulated.isPartial}
        />
      )}
    </main>
  );
}
