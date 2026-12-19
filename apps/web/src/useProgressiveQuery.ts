import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";

import { queryKeys, tablePreview, trainingStaleTime } from "./queryKeys.js";

export function useProgressiveQuery<T>({
  queryKey,
  queryFn,
  enabled = true
}: {
  readonly queryKey: QueryKey;
  readonly queryFn: (input?: { readonly limit?: number }) => Promise<T>;
  readonly enabled?: boolean;
}) {
  const client = useQueryClient();
  // Sync and roster changes explicitly invalidate these large lists.
  const staleTime = queryKey === queryKeys.findProblemsOverview ||
    queryKey === queryKeys.upsolvingOverview || queryKey === queryKeys.upsolvingContests ||
    queryKey === queryKeys.contestFinderOverview
    ? trainingStaleTime : 30_000;
  const cached = client.getQueryData<T>(queryKey);
  const initial = useQuery({
    queryKey: [...queryKey, tablePreview],
    queryFn: () => queryFn(tablePreview),
    enabled: enabled && cached === undefined,
    staleTime,
    retry: false
  });
  const full = useQuery({
    queryKey,
    queryFn: () => queryFn(),
    // A separate request lets the initial rows render before the full response.
    enabled: enabled && (cached !== undefined || initial.isFetched),
    staleTime
  });
  const data = full.data ?? initial.data;
  return {
    ...full,
    data,
    isPartial: full.data === undefined,
    isLoading: enabled && data === undefined && !full.isError,
    isFetching: initial.isFetching || full.isFetching
  };
}
