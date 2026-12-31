import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { localizedErrorMessage } from "./i18n/localizedMessage.js";
import { readCatalog, saveCatalog } from "./problemCatalogStorage.js";
import { catalogPreview, upsolvingPreview } from "./problemQueries.js";
import { applyReviews, indexProblems, mergeSnapshot, type CompleteSnapshot } from "./problemSnapshot.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { useToaster } from "./Toaster.js";
import { trpc } from "./trpc.js";

const queryKey = queryKeys.problemSnapshot;
type Edit = Parameters<typeof trpc.upsolving.setProblemStatus.mutate>[0];

export function useProblemSnapshot() {
  const client = useQueryClient();
  const { t } = useTranslation("upsolving");
  const toaster = useToaster();
  const catalog = useQuery({ ...catalogPreview, enabled: false });
  const upsolving = useQuery({ ...upsolvingPreview, enabled: false });
  const query = useQuery({
    queryKey,
    staleTime: trainingStaleTime,
    structuralSharing: false,
    retry: false,
    queryFn: async ({ signal }): Promise<CompleteSnapshot> => {
      const current = client.getQueryData<CompleteSnapshot>(queryKey);
      const cached = current ?? await readCatalog();
      signal.throwIfAborted();
      // Keep the fast first rows on a cold visit, independently of the larger transfer.
      if (!cached) {
        void client.prefetchQuery(catalogPreview);
        void client.prefetchQuery(upsolvingPreview);
      }
      const result = await trpc.findProblems.snapshot.query(cached?.versions, {
        signal, context: { skipBatch: true }
      });
      signal.throwIfAborted();
      const snapshot = mergeSnapshot(result, cached);
      if (current && !result.catalog && !result.statistics && !result.personal) return current;
      if (result.catalog || result.statistics) void saveCatalog(snapshot);
      return snapshot;
    }
  });
  const data = query.data;
  const index = useMemo(() => data && indexProblems(data),
    [data?.catalog, data?.statistics, data?.personal.attempted, data?.personal.solved,
      data?.personal.practice, data?.personal.practiceCutoffs, data?.personal.friendCounts, data?.personal.simulated, data?.personal.extra, data?.personal.extraStatistics]);
  const rows = useMemo(() => index && data && applyReviews(index, data.personal.manual), [index, data]);
  const mutation = useMutation({
    mutationFn: async (input: Edit) => {
      const active = client.getQueryCache().find({ queryKey, exact: true });
      const before = active?.state;
      const row = index?.byKey.get(input.judge + ":" + input.problemJudgeId);
      await trpc.upsolving.setProblemStatus.mutate(input);
      // A late completion from a previous session must not write into a new account.
      if (!active || active !== client.getQueryCache().find({ queryKey, exact: true })) return;
      void client.cancelQueries({ queryKey: queryKeys.recapActivity });
      void client.invalidateQueries({ queryKey: queryKeys.recapActivity });
      for (const preview of [catalogPreview, upsolvingPreview]) {
        client.removeQueries({ queryKey: preview.queryKey, exact: true });
      }
      if (!data || !row || !before || active.state !== before || before.data !== data ||
          before.fetchStatus !== "idle" || before.isInvalidated) {
        await client.cancelQueries({ queryKey });
        return client.invalidateQueries({ queryKey });
      }
      const manual = { ...data.personal.manual };
      if (input.status === null) delete manual[row.id];
      else manual[row.id] = input.status;
      client.setQueryData<CompleteSnapshot>(queryKey, {
        ...data, personal: { ...data.personal, manual }
      }, { updatedAt: before.dataUpdatedAt });
    },
    onError: error => toaster.error({ title: t("saveStatusError"), description: localizedErrorMessage(error) })
  });
  return { query, rows, level: index?.level, mutation, catalog: catalog.data, upsolving: upsolving.data };
}
