import "./i18n/registerLeetcodeSetupResources.js";
import { defaultLeetcodeRating, parseProblemLink, type LeetcodeDifficulty } from "@icpc-trainer/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BookOpen, ExternalLink, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { appPaths, leetcodeStatusUrl } from "./appNavigation.js";
import { Button, Card } from "./components/ui.js";
import { LeetCodeIcon } from "./JudgeDisplay.js";
import { useLeetcodeRows, type LeetcodeRow } from "./LeetcodeCatalog.js";
import { solvedSlugs } from "./leetcodeResponse.js";
import { queryKeys } from "./queryKeys.js";
import { trpc } from "./trpc.js";

type Page = NonNullable<ReturnType<typeof solvedSlugs>>;

function previewPages(pages: Page[], rows: Map<string, LeetcodeRow>) {
  const solves = new Map<string, LeetcodeDifficulty | null>();
  let ignored = 0;
  let count = 0;
  for (const page of pages) {
    ignored += page.ignored;
    count += page.count;
    for (const [slug, difficulty] of page.solves) {
      solves.set(slug, difficulty ?? solves.get(slug) ?? null);
    }
  }
  const fresh = [];
  for (const [slug, difficulty] of solves) {
    const row = rows.get(slug);
    if (row?.completed) continue;
    const name = row?.name ?? parseProblemLink("https://leetcode.com/problems/" + slug + "/")?.title ?? slug;
    const fallback = !row?.sourceRating;
    fresh.push({ slug, name, difficulty, fallback, rating: fallback ? defaultLeetcodeRating(difficulty) : row?.rating });
  }
  const totals = new Set(pages.flatMap(page => page.total === null ? [] : [page.total]));
  const expected = !ignored && totals.size === 1 ? [...totals][0] : undefined;
  return { fresh, expected, known: solves.size - fresh.length, ignored, duplicates: count - ignored - solves.size };
}

export function LeetcodeProgressImport() {
  const { t, i18n } = useTranslation("training");
  const client = useQueryClient();
  const navigate = useNavigate();
  const { catalog, progress, imports, rows } = useLeetcodeRows();
  const reader = useRef<HTMLIFrameElement>(null);
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<Page | null>(null);
  const [invalid, setInvalid] = useState(false);
  // Keep only the parsed solve metadata for previous pages, never the raw responses.
  const [pages, setPages] = useState<Page[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const index = useMemo(() => new Map(rows.map(row => [row.slug, row])), [rows]);
  const { fresh, expected, known, ignored, duplicates } = useMemo(
    () => previewPages(response ? [...pages, response] : pages, index), [pages, response, index]
  );
  const captured = fresh.length + known;
  const showTotal = expected !== undefined && expected >= captured;
  const selected = fresh.filter(row => !excluded.has(row.slug));
  const completed = rows.filter(row => row.completed).length;

  function reset() {
    setInvalid(false);
    setResponse(null);
    setRevision(key => key + 1);
    setPages([]);
    setExcluded(new Set());
  }

  const save = useMutation({
    mutationFn: async (selection: typeof fresh) => {
      let imported = 0;
      for (let i = 0; i < selection.length; i += 100) {
        const batch = selection.slice(i, i + 100);
        const difficulties: Record<string, LeetcodeDifficulty> = {};
        for (const item of batch) {
          if (item.fallback && item.difficulty) difficulties[item.slug] = item.difficulty;
        }
        const result = await trpc.leetcode.importSolved.mutate({
          slugs: batch.map(item => item.slug),
          ...(Object.keys(difficulties).length ? { difficulties } : {})
        });
        imported += result.imported;
      }
      return imported;
    },
    onSuccess: reset,
    // A later batch can fail after an earlier one was saved.
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.leetcodeImports })
  });

  const { isPending, reset: clearSave } = save;
  useEffect(() => {
    function receive(event: MessageEvent) {
      // The reader has an opaque origin. Accept messages only from this exact frame.
      if (isPending || !reader.current || event.source !== reader.current.contentWindow ||
          event.origin !== "null" || event.data?.type !== "leetcode-solves") return;
      const json = event.data.json;
      if (typeof json !== "string") return;
      const parsed = json && json.length <= 5000000 ? solvedSlugs(json) : null;
      setInvalid(Boolean(json && !parsed));
      setResponse(parsed);
      clearSave();
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [isPending, clearSave]);

  const failed = catalog.isError || imports.isError || progress.isError;
  const loading = catalog.data === undefined || !imports.data || progress.isLoading;
  const pageCount = pages.length + (response ? 1 : 0);
  return <main className="mx-auto w-full max-w-3xl px-4 py-8 text-sm text-zinc-100 sm:px-8">
    <Link to="/connect-judges/$provider" params={{ provider: "leetcode" }}
      className="mb-6 inline-flex items-center gap-2 text-zinc-300 hover:text-white">
      <ArrowLeft className="size-4" aria-hidden="true" /> LeetCode · CLIST
    </Link>
    <h1 className="flex items-center gap-3 text-2xl font-semibold">
      <LeetCodeIcon className="size-7 shrink-0" />{t("leetcode.importLink")}
    </h1>
    <p className="mt-2 leading-6 text-zinc-400">{t("leetcode.manualAbout")}</p>
    <a href={appPaths.leetcodeImportGuide} target="_blank" rel="noreferrer"
      className="my-5 flex items-center gap-3 rounded-lg border border-blue-400/25 bg-blue-400/10 p-3 font-medium text-blue-200 hover:bg-blue-400/20">
      <BookOpen className="size-5 shrink-0" aria-hidden="true" />
      {t("leetcode.walkthrough")}<ExternalLink className="ml-auto size-4 shrink-0" aria-hidden="true" />
    </a>

    {failed ? <Button variant="secondary" onClick={() => {
      void catalog.refetch();
      void imports.refetch();
      void progress.refetch();
    }}>{t("retry")}</Button> : loading ? <p role="status">{t("loading")}</p> : <>
      <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
        <Card className="space-y-3 p-4 sm:p-5">
          <h2 className="text-base font-semibold">{t("leetcode.paste")}</h2>
          <p className="leading-6 text-zinc-300">
            <Trans ns="training" i18nKey="leetcode.pageHelp" components={{
              page: <a href={leetcodeStatusUrl} target="_blank" rel="noreferrer nofollow"
                className="text-blue-300 underline underline-offset-4" />
            }} />
          </p>
          <iframe key={revision} ref={reader} title={t("leetcode.paste")} sandbox="allow-scripts"
            referrerPolicy="no-referrer" inert={isPending}
            src={"/tutorials/leetcode-archive.html#" + (i18n.language.startsWith("es") ? "es" : "en")}
            className="h-52 w-full rounded-lg border border-blue-400/30 sm:h-44" />
          <p className="text-xs leading-5 text-zinc-400">{t("leetcode.responsePrivacy")}</p>
          {invalid && <p role="alert" className="text-amber-200">{t("leetcode.badResponse")}</p>}
          {response && <div className="space-y-1 text-blue-200">
            <p>{response.total === null
              ? t("leetcode.pageSize", { size: response.count })
              : t("leetcode.pageOf", { size: response.count, total: response.total })}</p>
            {!showTotal && response.hasMore &&
              <p>{t("leetcode.morePages")}</p>}
            {!response.solves.size && <p className="text-amber-200">{t("leetcode.noSolved")}</p>}
          </div>}
          {pageCount > 0 && <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!response?.solves.size} onClick={() => {
              if (!response) return;
              setPages([...pages, response]);
              setResponse(null);
              setRevision(key => key + 1);
            }}><Plus className="size-4" aria-hidden="true" />{t("leetcode.addPage")}</Button>
            <Button variant="ghost" onClick={() => { reset(); save.reset(); }}>{t("leetcode.clearPages")}</Button>
          </div>}
        </Card>

        {pageCount > 0 && <Card className="space-y-3 p-4 sm:p-5">
          <h2 className="text-base font-semibold">{t("leetcode.reviewPages", { count: pageCount })}</h2>
          {showTotal && <div className="space-y-1">
            <p className="font-medium">{t("leetcode.captured", { size: captured, total: expected })}</p>
            {expected > captured && <p className="text-amber-200">{t("leetcode.moreNeeded", { total: expected - captured })}</p>}
          </div>}
          <p role="status" className="leading-6 text-zinc-300">
            {t("leetcode.responseMatches", { fresh: fresh.length, known, duplicates, ignored })}
          </p>
          {!fresh.length && known > 0 && <p className="text-zinc-300">{t("leetcode.alreadyImported")}</p>}
          {fresh.some(item => item.fallback) && <p className="text-xs leading-5 text-zinc-400">{t("leetcode.defaults")}</p>}
          {fresh.length > 0 && <>
            <div className="max-h-64 divide-y divide-zinc-800 overflow-y-auto rounded-md border border-zinc-800">
              {fresh.map(row => <label key={row.slug} className="flex items-center gap-3 px-3 py-2 hover:bg-zinc-900">
                <input type="checkbox" checked={!excluded.has(row.slug)} aria-label={row.name} onChange={() => {
                  const next = new Set(excluded);
                  if (next.has(row.slug)) next.delete(row.slug);
                  else next.add(row.slug);
                  setExcluded(next);
                }} />
                <span className="min-w-0 break-words">{row.name}</span>
                <span className="ml-auto shrink-0 text-xs tabular-nums text-zinc-400">
                  {row.fallback && t("leetcode.defaultRating") + " · "}{row.rating}
                </span>
              </label>)}
            </div>
            <Button disabled={invalid || !selected.length} onClick={() => save.mutate(selected, {
              onSuccess: () => void navigate({ to: appPaths.findProblems })
            })}>
              {t("leetcode.confirmImport", { total: selected.length })}
            </Button>
          </>}
        </Card>}
      </fieldset>
      {save.isSuccess && <p role="status" className="mt-4 text-emerald-300">{t("leetcode.imported", { count: save.data })}</p>}
      {save.isError && <p role="alert" className="mt-4 text-amber-300">{t("leetcode.importFailed")}</p>}
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-zinc-400">
        <span>{t("leetcode.count", { total: completed })}</span>
        {(save.isSuccess || completed > 0) && <Link to="/find-problems" search={{ judges: "leetcode", status: "solved" }}
          className="text-blue-300 underline underline-offset-2">{t("leetcode.viewCompleted")}</Link>}
      </div>
    </>}
  </main>;
}
