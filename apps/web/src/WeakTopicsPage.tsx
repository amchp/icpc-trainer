import { useUsage } from "./usage.js";
import "./i18n/registerWeakTopicsResources.js";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUp, BookOpen, ChevronDown, ChevronRight, CircleHelp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths, type GuideLabelKey } from "./appNavigation.js";
import { Card } from "./components/ui.js";
import { formatNumber } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { cn } from "./lib.js";
import { TableLoadState } from "./TableLoadState.js";
import { useProblemSnapshot } from "./useProblemSnapshot.js";
import { WeakTopicIcon } from "./WeakTopicIcon.js";
import { compareTopics, type TopicResult } from "./weakTopics.js";

const guides = new Map<string, GuideLabelKey & keyof typeof appPaths>([
  ["dp", "dynamicProgramming"],
  ["graphs", "graphTheory"],
  ["binary search", "binarySearch"],
  ["data structures", "dataStructures"],
  ["greedy", "greedy"],
  ["brute force", "bruteForce"]
]);

const columns = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem] sm:px-5";
const link = "inline-flex items-center gap-1.5 rounded text-blue-300 hover:underline focus-visible:ring-2 focus-visible:ring-blue-400";

function PracticeLink({ topic, name }: { topic: TopicResult; name: string }) {
  const observe = useUsage();
  const { t } = useTranslation("training");
  return (
    <Link onClick={() => observe({ event: "weak_topic_practice_opened" })} to={appPaths.findProblems} search={topic.search}
      className="inline-flex min-h-9 items-center justify-center gap-1.5 justify-self-end rounded-md border border-blue-500/35 bg-blue-500/10 px-2.5 text-xs font-medium whitespace-nowrap text-blue-300 hover:border-blue-400 hover:bg-blue-500/20 focus-visible:ring-2 focus-visible:ring-blue-400 sm:text-[13px]">
      <span className="flex flex-col items-center sm:flex-row sm:gap-1">
        {t("weak.practice")}
        <span className="tabular-nums">≤ {topic.search.maxRating}</span>
      </span>
      <span className="sr-only"> · {name}</span>
      <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

function Evidence({ topic, name, close }: { topic: TopicResult; name: string; close: () => void }) {
  const { t } = useTranslation(["training", "common"]);
  const tried = topic.misses.filter(problem => problem.hasSubmission).length;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const guide = guides.get(topic.tag);
  return (
    <dialog ref={dialog} aria-labelledby="topic-title" onClose={close}
      className="m-auto max-h-[90vh] w-[calc(100%_-_2rem)] max-w-lg rounded-xl border border-zinc-700 bg-zinc-950 text-sm text-zinc-300 shadow-2xl backdrop:bg-black/75">
      <form method="dialog" className="sticky top-0 flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950 px-5 py-3">
        <h2 id="topic-title" className="text-lg font-semibold text-zinc-100">{name}</h2>
        <button aria-label={t("common:close")} className="rounded p-2 hover:bg-zinc-800"><X className="size-4" /></button>
      </form>
      <div className="space-y-4 p-5">
        <div>
          <p className="font-semibold">{t("weak.breakdown", { missed: topic.misses.length, contests: topic.frequency })}</p>
          <p className="mt-1 text-zinc-400">{t("weak.detail", { tried, skipped: topic.misses.length - tried })}</p>
        </div>
        <div className="space-y-1 rounded-lg bg-zinc-900 p-3">
          <p className="font-medium">{t("weak.level", { level: topic.level })}</p>
          <p className="text-xs leading-relaxed text-zinc-400">{t("weak.estimate")}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PracticeLink topic={topic} name={name} />
          {guide && <Link className={link} to={appPaths[guide]}><BookOpen className="size-4" />{t("weak.guide")}</Link>}
        </div>
        <h3 className="font-medium">{t("weak.unsolved")}</h3>
        <ul className="divide-y divide-zinc-800">
          {topic.misses.map(problem =>
            <li key={problem.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0 break-words">
                <a href={problem.problemLink} target="_blank" rel="noreferrer" className="hover:text-blue-300 hover:underline">{problem.displayProblemName}</a>
                <p className="text-xs text-zinc-400">{problem.rating} · {problem.contestName}</p>
              </div>
              <span className={cn("shrink-0 text-xs", problem.hasSubmission ? "text-amber-300" : "text-zinc-400")}>
                {t(problem.hasSubmission ? "weak.tried" : "weak.skipped")}
              </span>
            </li>)}
        </ul>
      </div>
    </dialog>
  );
}

function Comparison({ data }: { data: ReturnType<typeof compareTopics> }) {
  const { t } = useTranslation("training");
  const { t: resources } = useTranslation("resources");
  const { locale } = useLocale();
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<string>();
  const { results } = data;
  const featured = results.filter(topic => topic.frequency >= 2).slice(0, 6);
  const shown = all ? results : featured;
  const current = results.find(topic => topic.tag === selected);
  const title = (tag: string) => {
    const guide = guides.get(tag);
    return guide ? resources(guide) : tag;
  };
  return (
    <>
      {data.total > 0 && <p className="mb-5 text-sm text-zinc-400" role="status">
        {t("weak.summary", { missed: formatNumber(data.missed, locale), total: formatNumber(data.total, locale), contests: data.contests })}
      </p>}
      <Card className="overflow-hidden">
        {!shown.length && <div className="space-y-2 p-5 text-sm">
          <h2 className="font-semibold">{t(results.length ? "weak.sparse" : data.total ? "weak.empty" : "weak.noData")}</h2>
          {!data.total && <p className="text-zinc-400">{t("weak.need")}</p>}
          <Link className={link} to={appPaths.findProblems}>{t("weak.find")} <ArrowRight className="size-4" /></Link>
        </div>}
        {shown.length > 0 && <div className={cn(columns, "hidden bg-zinc-900 py-3 text-xs text-zinc-400 sm:grid")}>
          <span>{t("weak.topic")}</span>
          <span>{t("weak.frequency")}</span>
          <span className="flex items-center justify-end gap-1">
            {t("weak.maximum")}<ArrowUp className="size-3.5" aria-hidden="true" />
          </span>
        </div>}
        {shown.map(topic => {
          const { tag, frequency, contests } = topic;
          const name = title(tag);
          return (
            <div key={tag} className={cn(columns, "border-t border-zinc-800 py-4 sm:py-5")}>
              <button className="flex min-w-0 items-center gap-2 rounded text-left hover:text-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400"
                aria-label={t("weak.evidence", { name })} aria-haspopup="dialog" onClick={() => setSelected(tag)}>
                <WeakTopicIcon tag={tag} />
                <span className="min-w-0 text-xs leading-tight sm:text-[13px] font-semibold break-words">
                  <span className="flex items-center gap-1">
                    {name}<ChevronRight className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                  </span>
                  <span className="mt-1 block text-xs font-normal text-zinc-400">{t("weak.missed", { missed: topic.misses.length, total: topic.total })}</span>
                </span>
              </button>
              <div className="flex items-center gap-3 text-xs tabular-nums max-sm:col-span-2 max-sm:row-start-2">
                <div className="h-2 flex-1 rounded-sm bg-zinc-800" aria-hidden="true">
                  <div className="h-full rounded-sm bg-blue-400" style={{ width: 100 * frequency / contests + "%" }} />
                </div>
                <span className="text-right text-zinc-300">
                  {t("weak.ratio", { frequency, contests })}
                </span>
              </div>
              <PracticeLink topic={topic} name={name} />
            </div>
          );
        })}
        {results.length > featured.length && <div className="flex justify-center border-t border-zinc-800 px-4 py-3 text-xs">
          <button className={link} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t("weak.less") : t("weak.all", { count: results.length })}
            <ChevronDown className={cn("size-3.5", all && "rotate-180")} />
          </button>
        </div>}
      </Card>
      <details className="mt-4 text-xs text-zinc-400">
        <summary className="flex w-fit cursor-pointer items-center gap-1.5 hover:text-blue-300"><CircleHelp className="size-4" />{t("weak.method")}</summary>
        <div className="mt-3 space-y-2 leading-relaxed"><p>{t("weak.compare")}</p><p>{t("weak.explain")}</p><p>{t("weak.estimate")}</p></div>
      </details>
      {current && <Evidence topic={current} name={title(current.tag)} close={() => setSelected(undefined)} />}
    </>
  );
}

export function WeakTopicsPage() {
  const { t } = useTranslation(["training", "shell"]);
  const { query, rows } = useProblemSnapshot();
  const data = useMemo(() => rows && compareTopics(rows), [rows]);
  const title = t("shell:nav.weakTopics");
  return (
    <main className="mx-auto w-full max-w-[904px] px-4 py-7 sm:px-8 sm:py-9">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">{title}</h1>
      <TableLoadState query={{ ...query, isPartial: !rows || query.isError }} />
      {data && <Comparison data={data} />}
    </main>
  );
}
