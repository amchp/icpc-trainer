import { useUsage } from "./usage.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePreference } from "./UsageProvider.js";
import { useLeetcodeStatus } from "./useLeetcode.js";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Copy, Loader2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  Badge,
  Button,
} from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { localizedErrorMessage } from "./i18n/localizedMessage.js";
import { JudgeDisplay, judgeDisplayLabels, type JudgeDisplayId } from "./JudgeDisplay.js";
import { connectJudgeProviders } from "./connectJudgeProviders.js";
import { cn } from "./lib.js";
import { trpc } from "./trpc.js";
import { useToaster } from "./Toaster.js";

export function AccountPage(): React.JSX.Element {
  const { t } = useTranslation("judges");
  const observe = useUsage();
  const navigate = useNavigate();
  const highlightMcp = useRouterState({ select: state => state.location.hash === "mcp" });
  const mcpSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (highlightMcp) mcpSection.current?.focus({ preventScroll: true });
  }, [highlightMcp]);
  const { connectedJudges, credentialStatus, refresh } = useConnectedJudges();
  const leetcode = useLeetcodeStatus();
  const toaster = useToaster();
  const [clearing, setClearing] = useState<JudgeDisplayId | "all" | null>(null);
  const connected = (id: JudgeDisplayId) => id === "leetcode"
    ? Boolean(leetcode.data && !leetcode.data.expired)
    : credentialStatus[id].saved;
  const missingJudges = connectJudgeProviders.filter(({ id }) => !connected(id));

  const [reviewUrl, setReviewUrl] = useState<string | null>();
  const [connecting, setConnecting] = useState(false);

  const showConnection = async () => {
    setConnecting(true);
    try {
      setReviewUrl(await trpc.account.reviewUrl.query());
    } catch (error) {
      toaster.error({ title: t("reviewError"), description: localizedErrorMessage(error) });
    } finally {
      setConnecting(false);
    }
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      observe({ event: "mcp_url_copied" });
      toaster.success({ title: t("reviewCopied") });
    } catch {
      toaster.error({ title: t("reviewCopyError") });
    }
  };

  const clearJudge = async (judge: JudgeDisplayId): Promise<void> => {
    setClearing(judge);
    try {
      if (judge === "leetcode") {
        await trpc.leetcode.disconnect.mutate();
        await leetcode.refetch();
      } else {
        await trpc.credentials.clear.mutate(judge);
        await refresh();
      }
    } catch (error) {
      toaster.error({
        title: t("clearError", { judge: judgeDisplayLabels[judge] }),
        description: localizedErrorMessage(error)
      });
    } finally {
      setClearing(null);
    }
  };

  const clearAllJudges = async (): Promise<void> => {
    setClearing("all");
    try {
      await Promise.all([
        ...connectedJudges.map(judge => trpc.credentials.clear.mutate(judge.id)),
        trpc.leetcode.disconnect.mutate().then(() => leetcode.refetch())
      ]);
      await refresh();
    } catch (error) {
      toaster.error({
        title: t("clearAllError"),
        description: localizedErrorMessage(error)
      });
    } finally {
      setClearing(null);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
      <section className="mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("subtitle")}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="mt-4 border-red-950/80 text-red-200 hover:border-red-500/70 hover:bg-red-950/30"
          disabled={(!leetcode.data && connectedJudges.length === 0) || clearing !== null}
          onClick={() => void clearAllJudges()}
        >
          {clearing === "all" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />}
          {t("clearAll")}
        </Button>
      </section>

      <section className="space-y-8">
        <div className="py-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">{t("connectedJudges")}</h2>
            {missingJudges.length > 0 ? (
              <Button type="button" onClick={() => void navigate({ to: "/connect-judges" })}>
                <Plus className="size-4" aria-hidden="true" />
                {t("connectJudge")}
              </Button>
            ) : (
              <p className="text-sm text-zinc-500">{t("allConnected")}</p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {connectJudgeProviders.map((judge) => {
              const saved = connected(judge.id);
              return (
                <div key={judge.id} className="rounded-md border border-zinc-800 p-4">
                  <div className="flex h-full flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <JudgeDisplay judge={judge.id} />
                      <Badge className={saved ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-zinc-700 bg-zinc-900 text-zinc-400"}>
                        {saved ? t("connected") : t("missing")}
                      </Badge>
                    </div>
                    {judge.id === "leetcode" && leetcode.data && (
                      <Button variant="ghost" className="ml-auto h-8 text-blue-300"
                        onClick={() => void navigate({ to: "/connect-judges/$provider", params: { provider: "leetcode" } })}>
                        {t(saved ? "reviewSolves" : "reconnectClist")}
                      </Button>
                    )}
                    {saved || (judge.id === "leetcode" && leetcode.data) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-8 text-zinc-400 hover:text-red-300"
                        disabled={clearing !== null}
                        onClick={() => void clearJudge(judge.id)}
                      >
                        {clearing === judge.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <X className="size-3.5" aria-hidden="true" />}
                        {t("clear")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      <section
        id="mcp"
        ref={mcpSection}
        aria-labelledby="mcp-heading"
        tabIndex={-1}
        className={cn(
          "flex scroll-mt-4 flex-col items-start gap-4 border-t border-zinc-800 py-6 sm:flex-row sm:items-center sm:justify-between",
          highlightMcp && "rounded-xl border-transparent bg-blue-500/5 px-4 ring-1 ring-blue-400/40"
        )}
      >
        <div className="max-w-xl">
          <h2 id="mcp-heading" className="text-sm font-semibold text-zinc-100">{t("reviewTitle")}</h2>
          <p className="mt-1 text-sm text-zinc-400">{t("reviewDescription")}</p>
        </div>
        {reviewUrl === undefined ? (
          <Button type="button" variant="secondary" disabled={connecting} onClick={() => void showConnection()}>
            {connecting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {t("reviewConnect")}
          </Button>
        ) : reviewUrl === null ? (
          <p role="status" className="text-sm text-zinc-400">{t("reviewDisabled")}</p>
        ) : (
          <div className="min-w-0 space-y-2 text-sm">
            <p className="text-zinc-300">{t("reviewInstructions")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="select-all break-all text-emerald-300">{reviewUrl}</code>
              <Button type="button" variant="secondary" onClick={() => void copyUrl(reviewUrl)}>
                <Copy className="size-4" aria-hidden="true" />
                {t("reviewCopy")}
              </Button>
            </div>
          </div>
        )}
      </section>
      <UsagePreference />
    </main>
  );
}

function UsagePreference() {
  const { t } = useTranslation("judges");
  const { query, queryKey } = usePreference();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (value: boolean) => trpc.analytics.setPreference.mutate(value),
    onSuccess: async value => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, value);
    }
  });
  return <section className="mt-8 border-t border-zinc-800 pt-6">
    <h2 className="font-semibold">{t("usageTitle")}</h2>
    <p className="mt-2 max-w-2xl text-sm text-zinc-400">{t("usageDescription")}</p>
    <div className="mt-4 flex gap-2">
      {[false, true].map(value => <Button type="button" key={String(value)}
        aria-pressed={query.data === value} variant={query.data === value ? "default" : "secondary"}
        disabled={!query.isSuccess || save.isPending || query.data === value}
        onClick={() => save.mutate(value)}>{t(value ? "usageOn" : "usageOff")}</Button>)}
    </div>
    {(query.isError || save.isError) && <p role="alert" className="mt-2 text-sm text-amber-200">
      {t("usageError")} {query.isError && <button className="underline" onClick={() => void query.refetch()}>{t("usageRetry")}</button>}
    </p>}
  </section>;
}
