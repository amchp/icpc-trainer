import type { FindProblemsOverview, UpsolvingOverview } from "@icpc-trainer/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { localizedErrorMessage } from "./i18n/localizedMessage.js";
import { queryKeys } from "./queryKeys.js";
import { useToaster } from "./Toaster.js";
import { trpc } from "./trpc.js";

type StatusInput = Parameters<typeof trpc.upsolving.setProblemStatus.mutate>[0];

export function useProblemStatusMutation() {
  const client = useQueryClient();
  const { t } = useTranslation("upsolving");
  const toaster = useToaster();

  return useMutation({
    mutationFn: async (input: StatusInput) => {
      const keys = input.judge === "codeforces"
        ? [queryKeys.findProblemsOverview, queryKeys.upsolvingOverview]
        : [queryKeys.upsolvingOverview];
      const snapshots = keys.map((queryKey) => ({
        queryKey,
        state: client.getQueryState<FindProblemsOverview | UpsolvingOverview>(queryKey)
      }));
      await trpc.upsolving.setProblemStatus.mutate(input);

      await Promise.all([queryKeys.recapActivity, queryKeys.problemSnapshot].map(async queryKey => {
        await client.cancelQueries({ queryKey });
        await client.invalidateQueries({ queryKey });
      }));
      await Promise.all(snapshots.map(async ({ queryKey, state }) => {
        const data = state?.data;
        const status = input.status;
        // Only the server knows the underlying status on revert or whether a
        // newly reviewed problem now belongs in the simulated contest list.
        if (!data || status === null || state.fetchStatus !== "idle" || state.isInvalidated ||
            state.status !== "success" || client.getQueryState(queryKey) !== state) {
          // Invalidating alone can reuse a pending first fetch from before the save.
          if (client.isFetching({ queryKey })) await client.cancelQueries({ queryKey });
          return client.invalidateQueries({ queryKey });
        }
        const options = { updatedAt: state.dataUpdatedAt };
        if ("summary" in data) {
          const index = data.rows.findIndex((row) =>
            row.judge === input.judge && row.problemJudgeId === input.problemJudgeId);
          const row = data.rows[index];
          if (!row || row.status === "solved") return client.invalidateQueries({ queryKey });
          client.setQueryData<UpsolvingOverview>(queryKey, {
            ...data,
            rows: data.rows.with(index, { ...row, status }),
            summary: {
              ...data.summary,
              attemptedCount: data.summary.attemptedCount - (row.status === "attempted" ? 1 : 0)
            }
          }, options);
        } else {
          const index = data.rows.findIndex((row) => row.problemJudgeId === input.problemJudgeId);
          const row = data.rows[index];
          if (!row) return client.invalidateQueries({ queryKey });
          client.setQueryData<FindProblemsOverview>(queryKey, {
            ...data,
            rows: data.rows.with(index, { ...row, status })
          }, options);
        }
      }));
    },
    onError: (error) => toaster.error({
      title: t("saveStatusError"),
      description: localizedErrorMessage(error)
    })
  });
}
