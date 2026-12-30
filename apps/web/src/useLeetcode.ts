import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { trpc } from "./trpc.js";

export function useLeetcodeStatus() {
  return useQuery({
    queryKey: queryKeys.leetcodeProgress,
    staleTime: trainingStaleTime,
    retry: false,
    queryFn: ({ signal }) => trpc.leetcode.status.query(undefined, { signal })
  });
}

// Mounted once in the signed-in header. Catch up on return without scheduling a server job.
export function useLeetcodeSync() {
  const client = useQueryClient();
  const { data } = useLeetcodeStatus();
  const connected = !!data && !data.expired;
  const attemptedAt = data?.attemptedAt;
  const { mutate, isPending } = useMutation({
    mutationFn: (manual: boolean) => trpc.leetcode.sync.mutate({ manual }, { context: { skipBatch: true } }),
    onMutate: () => client.getQueryData(queryKeys.leetcodeProgress),
    onSuccess: (result, _manual, before) => {
      const queryKey = queryKeys.leetcodeProgress;
      // A disconnect, reconnect or overlapping read may have changed the account.
      if (client.isFetching({ queryKey }) || client.getQueryData(queryKey) !== before) {
        return client.invalidateQueries({ queryKey });
      }
      client.setQueryData(queryKey, result);
    }
  });
  useEffect(() => {
    if (!connected || attemptedAt === undefined) return;
    let lastAttempt = attemptedAt;
    const check = () => {
      if (document.hidden || !navigator.onLine || Date.now() - lastAttempt < 600_000) return;
      lastAttempt = Date.now();
      mutate(false);
    };
    check();
    const timer = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [connected, attemptedAt, mutate]);
  return { connected, isPending, sync: () => mutate(true) };
}
