import type { UpsolvingOverview } from "@icpc-trainer/api";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { queryKeys } from "./queryKeys.js";
import { trpc } from "./trpc.js";
import { useProgressiveQuery } from "./useProgressiveQuery.js";

export function useSimulatedContests() {
  const client = useQueryClient();
  const overview = client.getQueryState<UpsolvingOverview>(queryKeys.upsolvingOverview);
  const summary = client.getQueryState(queryKeys.upsolvingContests);
  const cachedContests = overview?.data && !overview.isInvalidated &&
    (!summary?.data || summary.isInvalidated || overview.dataUpdatedAt > summary.dataUpdatedAt)
    ? overview.data.contests : undefined;
  const query = useProgressiveQuery({
    queryKey: queryKeys.upsolvingContests,
    queryFn: (input) => trpc.upsolving.contests.query(input),
    enabled: !cachedContests
  });

  // A sync on Problems can refresh the overview while an older summary is still cached.
  useEffect(() => {
    if (!cachedContests || !overview || client.getQueryState(queryKeys.upsolvingOverview) !== overview) return;
    client.setQueryData(queryKeys.upsolvingContests, {
      contests: cachedContests
    }, { updatedAt: overview.dataUpdatedAt });
  }, [cachedContests, client, overview]);

  return cachedContests
    ? { ...query, data: { contests: cachedContests }, isPartial: false, error: null, isError: false }
    : query;
}
