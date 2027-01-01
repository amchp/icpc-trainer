import "./i18n/registerLeetcodeSetupResources.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CircleCheck, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button, Card, FieldLabel, Input, Label, Separator } from "./components/ui.js";
import { ConnectJudgesFormHeader } from "./ConnectJudgesFormHeader.js";
import type { ProviderConnectJudgeFormProps } from "./connectJudgesShared.js";
import { formatDateTime } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { LeetCodeIcon } from "./JudgeDisplay.js";
import { useLeetcodeRows } from "./LeetcodeCatalog.js";
import { queryKeys } from "./queryKeys.js";
import { trpc } from "./trpc.js";
import { useLeetcodeStatus } from "./useLeetcode.js";

type Progress = NonNullable<ReturnType<typeof useLeetcodeStatus>["data"]>;

function ImportLink() {
  const { t } = useTranslation("training");
  return <Link to={appPaths.leetcodeImport}
    className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-100 hover:border-blue-400 hover:bg-zinc-900">
    {t("leetcode.different")}
    <ArrowRight className="size-4" aria-hidden="true" />
  </Link>;
}

function SolveReview({ data }: { data: Progress }) {
  const { t } = useTranslation("training");
  const { locale } = useLocale();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [reopened, setReopened] = useState(false);
  const [search, setSearch] = useState("");
  const { rows } = useLeetcodeRows();
  const confirm = useMutation({
    mutationFn: () => trpc.leetcode.confirmSolves.mutate({ checkedAt: data.checkedAt }),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.leetcodeProgress })
  });

  function finishSetup() {
    setReopened(false);
    void navigate({ to: appPaths.findProblems });
  }

  if (data.reviewed && !reopened) return <div className="space-y-3">
    <p className="flex items-center gap-2 text-emerald-300" role="status">
      <CircleCheck className="size-4" />{t("leetcode.setupComplete")}
    </p>
    <p className="text-zinc-400">{t("leetcode.coverage")}</p>
    <div className="flex flex-wrap items-center gap-3">
      <Link to="/find-problems" search={{ judges: "leetcode", status: "solved" }}
        className="text-blue-300 underline underline-offset-2">{t("leetcode.viewCompleted")}</Link>
      <Button variant="ghost" onClick={() => { setSearch(""); setReopened(true); }}>{t("leetcode.reviewAgain")}</Button>
    </div>
    <ImportLink />
  </div>;

  const problems = rows.filter(row => row.completed);
  const manual = problems.filter(row => !row.detected).length;
  const query = search.trim().toLowerCase();
  const visible = problems.filter(row => row.search.includes(query));
  return <div className="space-y-4">
    <div>
      <h2 className="text-lg font-semibold" role="status">{t("leetcode.synced", { count: data.solves.length })}</h2>
      <p className="text-xs text-zinc-400">{data.username} · {formatDateTime(new Date(data.checkedAt), locale)}</p>
      {manual > 0 && <p className="mt-1 text-zinc-300">{t("leetcode.extra", { count: manual })}</p>}
    </div>
    {problems.length > 10 && <Input type="search" value={search} placeholder={t("leetcode.filterSolves")}
      aria-label={t("leetcode.filterSolves")} onChange={event => setSearch(event.target.value)} />}
    {visible.length ? <ul className="max-h-64 divide-y divide-zinc-800 overflow-y-auto rounded-md border border-zinc-800">
      {visible.map(row => <li key={row.slug}>
        <a href={row.link} target="_blank" rel="noreferrer"
          className="flex items-center gap-2 px-3 py-2 text-zinc-200 hover:bg-zinc-900 hover:underline">
          <CircleCheck className="size-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span className="break-words">{row.name}</span>
          {!row.detected && <span className="ml-auto text-xs text-zinc-400">{t("leetcode.fromImport")}</span>}
        </a>
      </li>)}
    </ul> : <p className="text-zinc-400">{t(problems.length ? "leetcode.noResults" : "leetcode.noClistSolves")}</p>}
    <p className="text-zinc-300">{t("leetcode.reviewQuestion")}{" "}
      <a href="https://leetcode.com/progress/" target="_blank" rel="noreferrer"
        className="text-blue-300 underline underline-offset-2">{t("leetcode.openProgress")} ↗</a>
    </p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={confirm.isPending || Boolean(data.failed || data.remaining)}
        onClick={() => data.reviewed ? finishSetup() : confirm.mutate(undefined, { onSuccess: finishSetup })}>
        {t("leetcode.matchesClist")}
      </Button>
      <ImportLink />
    </div>
    {confirm.isError && <p role="alert" className="text-amber-300">{t("leetcode.reviewFailed")}</p>}
  </div>;
}

export function LeetcodeConnection({ onChangeProvider, tutorialUrl }: ProviderConnectJudgeFormProps) {
  const { t } = useTranslation("training");
  const client = useQueryClient();
  const { data, isLoading, isError, refetch } = useLeetcodeStatus();
  const connected = data && !data.expired;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function connect(form: HTMLFormElement) {
    setBusy(true);
    setFailed(false);
    try {
      const values = new FormData(form);
      // Connecting already reads every CLIST solve page. Publish that result immediately.
      const synced = await trpc.leetcode.connect.mutate({
        username: String(values.get("username")), apiKey: String(values.get("apiKey"))
      }, { context: { skipBatch: true } });
      await client.cancelQueries({ queryKey: queryKeys.leetcodeProgress });
      client.setQueryData(queryKeys.leetcodeProgress, synced);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <Card className="overflow-hidden text-sm">
    <ConnectJudgesFormHeader title="LeetCode · CLIST" icon={<LeetCodeIcon className="size-4" />}
      disabled={busy} onChangeProvider={onChangeProvider} tutorialUrl={!isLoading && !isError && !connected ? tutorialUrl : undefined} />
    <Separator />
    <div className="space-y-4 p-5">
      {isLoading ? <p role="status">{t("loading")}</p> : isError ?
        <Button variant="secondary" onClick={() => void refetch()}>{t("retry")}</Button> :
        connected ? <>
          {!!data.remaining && <p role="status" className="text-blue-300">{t("leetcode.pending", { total: data.remaining })}</p>}
          {data.failed && <p role="alert" className="text-amber-300">{t("leetcode.stale")}</p>}
          <SolveReview key={data.username} data={data} />
        </> : <>
          {data?.expired && <p role="alert" className="text-amber-300">{t("leetcode.expired")}</p>}
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (!busy) void connect(event.currentTarget);
          }}>
            <Label>
              <FieldLabel>{t("leetcode.username")}</FieldLabel>
              <Input name="username" autoComplete="username" defaultValue={data?.username} required disabled={busy} maxLength={150} />
            </Label>
            <Label>
              <FieldLabel>{t("leetcode.key")}</FieldLabel>
              <Input name="apiKey" type="password" autoComplete="off" required disabled={busy} maxLength={256} />
            </Label>
            {failed && <p role="alert" className="text-amber-300">{t("leetcode.error")}</p>}
            <Button className="w-full" type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {t(busy ? "leetcode.checking" : "leetcode.connect")}
            </Button>
          </form>
        </>}
    </div>
  </Card>;
}
