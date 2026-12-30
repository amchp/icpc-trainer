import { useLeetcodeSync } from "./useLeetcode.js";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { judgeLabel } from "./judgeConfig.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { useSync } from "./SyncContext.js";
import { trpc } from "./trpc.js";
import { useToaster } from "./Toaster.js";

export function SyncButton(): React.JSX.Element {
  const { t } = useTranslation("shell");
  const { connectedJudges } = useConnectedJudges();
  const { startSync, status: syncStatus } = useSync();
  const leetcode = useLeetcodeSync();
  const toaster = useToaster();
  const dataStatusQuery = useQuery({
    queryKey: queryKeys.accountDataStatus,
    staleTime: trainingStaleTime,
    queryFn: () => trpc.account.dataStatus.query()
  });
  const connectedJudgeIds = new Set(connectedJudges.map((judge) => judge.id));
  const syncedContestJudges = dataStatusQuery.data?.syncedContestJudges ?? [];
  const syncTargetJudges = connectedJudges.map((judge) => judge.id);
  const missingSyncJudges = dataStatusQuery.data?.hasSyncedContests
    ? syncedContestJudges.filter((judge) => !connectedJudgeIds.has(judge))
    : [];

  return (
    <Button
      type="button"
      variant="secondary"
      aria-label={t("sync")}
      disabled={
        syncStatus === "running" ||
        leetcode.isPending || dataStatusQuery.isLoading ||
        (!leetcode.connected && syncTargetJudges.length === 0 && missingSyncJudges.length === 0)
      }
      onClick={() => {
        for (const judge of missingSyncJudges) {
          toaster.warning({
            title: t("judgeNotConnectedTitle", { judge: judgeLabel(judge) }),
            description: t("judgeNotConnectedDescription", { judge: judgeLabel(judge) })
          });
        }
        if (leetcode.connected) leetcode.sync();
        if (syncTargetJudges.length) startSync(syncTargetJudges);
      }}
    >
      <RefreshCw className={syncStatus === "running" || leetcode.isPending ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
      {t("sync")}
    </Button>
  );
}
