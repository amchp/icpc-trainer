import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight, BookOpen, Boxes, CalendarDays, ChartGantt, ChevronDown, ChevronRight,
  CircleHelp, Grid2X2, Layers, Network, ScanSearch, Tag, X, type LucideIcon
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths, type GuideLabelKey } from "./appNavigation.js";
import { Card } from "./components/ui.js";
import { formatDate, formatPercent } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { cn } from "./lib.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import { trpc } from "./trpc.js";
import { useProblemSnapshot } from "./useProblemSnapshot.js";
import { compareTopics, type TopicResult } from "./weakTopics.js";

const guides = new Map<string, { page: GuideLabelKey & keyof typeof appPaths; icon: LucideIcon; color: string }>([
  ["dp", { page: "dynamicProgramming", icon: Grid2X2, color: "text-violet-300" }],
  ["graphs", { page: "graphTheory", icon: Network, color: "text-emerald-300" }],
  ["binary search", { page: "binarySearch", icon: ScanSearch, color: "text-amber-300" }],
  ["data structures", { page: "dataStructures", icon: Layers, color: "text-rose-300" }],
  ["greedy", { page: "greedy", icon: ChartGantt, color: "text-emerald-300" }],
  ["brute force", { page: "bruteForce", icon: Boxes, color: "text-orange-300" }]
]);

const columns = "grid grid-cols-[1fr_auto] items-center gap-3 px-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem_9rem] sm:px-5";
const link = "inline-flex items-center gap-1.5 rounded text-blue-300 hover:underline focus-visible:ring-2 focus-visible:ring-blue-400";

function PracticeLink({ topic, name }: { topic: TopicResult; name: string }) {
  const { t } = useTranslation("training");
  return (
    <Link to={appPaths.findProblems} search={topic.search}
      className="inline-flex min-h-9 items-center justify-center gap-1.5 justify-self-end rounded-md border border-blue-500/35 bg-blue-500/10 px-2.5 text-xs font-medium whitespace-nowrap text-blue-300 hover:border-blue-400 hover:bg-blue-500/20 focus-visible:ring-2 focus-visible:ring-blue-400 sm:text-[13px]">
      {t("weak.practice")} {topic.search.minRating}<span className="sr-only"> · {name}</span>
      <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

function Evidence({ topic, name, close }: { topic: TopicResult; name: string; close: () => void }) {
  const { t } = useTranslation(["training", "upsolving", "common"]);
  const { locale } = useLocale();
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
          <p className="font-semibold">{t("weak.solved", { wins: topic.wins, total: topic.attempts.length })}</p>
          {topic.gap !== null && <p className="mt-1 text-zinc-400">{t("weak.detail", { rate: topic.rate, baseline: topic.baseline })}</p>}
        </div>
        <div className="space-y-1 rounded-lg bg-zinc-900 p-3">
          {topic.level === undefined ? t("weak.insufficient") : <>
            <p className="font-medium text-zinc-100">{t("weak.level", { level: topic.level })}</p>
            <p className="text-zinc-400">{t("weak.history", { total: topic.solves.length })}</p>
          </>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PracticeLink topic={topic} name={name} />
          {guide && <Link className={link} to={appPaths[guide.page]}><BookOpen className="size-4" />{t("weak.guide")}</Link>}
        </div>
        <h3 className="font-medium">{t("weak.recent")}</h3>
        <ul className="divide-y divide-zinc-800">
          {topic.attempts.toSorted((a, b) => b.time - a.time).map(({ problem, time }) =>
            <li key={problem.id} className="flex items-center justify-between gap-2 py-2">
              <div className="min-w-0 break-words">
                <a href={problem.problemLink} target="_blank" rel="noreferrer" className="hover:text-blue-300 hover:underline">{problem.displayProblemName}</a>
                <p className="text-xs text-zinc-400">{formatDate(new Date(time), locale)} · {problem.rating}</p>
              </div>
              {problem.status === "solved" ? <span className="text-xs text-emerald-300">{t("upsolving:status.solved")}</span>
                : <span className="text-xs text-rose-300">{t("upsolving:status.attempted")}</span>}
            </li>)}
        </ul>
      </div>
    </dialog>
  );
}

function Comparison({ data, widen }: { data: ReturnType<typeof compareTopics>; widen?: () => void }) {
  const { t } = useTranslation("training");
  const { t: resources } = useTranslation("resources");
  const { locale } = useLocale();
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<string>();
  const { results, sparse } = data;
  const shown = all ? results : results.filter(topic => topic.gap !== null && topic.gap < 0);
  const current = results.find(topic => topic.tag === selected);
  const title = (tag: string) => {
    const guide = guides.get(tag);
    return guide ? resources(guide.page) : tag;
  };
  return (
    <>
      <p className="mb-5 text-sm text-zinc-400" role="status">{t("weak.summary", { solved: data.solved, total: data.total })}</p>
      <Card className="overflow-hidden">
        {!shown.length && <div className="space-y-2 p-5 text-sm">
          <h2 className="font-semibold">{t(sparse ? "weak.sparse" : "weak.empty")}</h2>
          {sparse && <p className="text-zinc-400">{t("weak.need")}</p>}
          <div className="flex flex-wrap gap-4">
            {widen && <button className={link} onClick={widen}>{t("weak.allTime")}</button>}
            <Link className={link} to={appPaths.findProblems}>{t("weak.find")} <ArrowRight className="size-4" /></Link>
          </div>
        </div>}
        {shown.length > 0 && <div className={cn(columns, "hidden bg-zinc-900 py-3 text-xs text-zinc-400 sm:grid")}>
          <span>{t(all ? "weak.topic" : "weak.below")}</span><span>{t("weak.rate")}</span>
          <span className="text-right">{t("weak.gap")}</span><span className="text-right">{t("weak.find")}</span>
        </div>}
        {shown.map(topic => {
          const { tag, rate, gap, baseline } = topic;
          const guide = guides.get(tag);
          const Icon = guide?.icon ?? Tag;
          const name = title(tag);
          return (
            <div key={tag} className={cn(columns, "border-t border-zinc-800 py-4 sm:py-5")}>
              <button className="flex min-w-0 items-center gap-2 rounded text-left hover:text-blue-300 focus-visible:ring-2 focus-visible:ring-blue-400"
                aria-label={t("weak.evidence", { name })} aria-haspopup="dialog" onClick={() => setSelected(tag)}>
                <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg border border-current/20 bg-current/10 sm:size-9", guide?.color ?? "text-blue-300")}>
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 text-xs leading-tight sm:text-[13px] font-semibold break-words">
                  <span className="flex items-center gap-1">
                    {name}<ChevronRight className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                  </span>
                  <span className="mt-1 block text-xs font-normal text-zinc-400">{t("weak.solved", { wins: topic.wins, total: topic.attempts.length })}</span>
                </span>
              </button>
              <div className="flex items-center gap-2 text-xs tabular-nums max-sm:row-start-2">
                {gap === null ? <span className="text-zinc-400">{t("weak.small")}</span> : <>
                  <div className="relative h-2 flex-1 rounded-sm bg-zinc-800">
                    <div className="h-full rounded-sm bg-blue-400" style={{ width: rate + "%" }} />
                    <span className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-zinc-100" style={{ left: baseline + "%" }} />
                  </div>
                  <span className="w-9 text-right font-medium">{formatPercent(rate, locale)}</span>
                </>}
              </div>
              <span className={cn("text-right text-[13px] font-medium tabular-nums max-sm:row-start-2",
                gap === null || !gap ? "text-zinc-400" : gap < 0 ? "text-rose-300" : "text-emerald-300")}>
                {gap === null ? "—" : (gap > 0 ? "+" : "") + gap + " pp"}
              </span>
              <PracticeLink topic={topic} name={name} />
            </div>
          );
        })}
        {results.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 px-4 py-3 text-xs">
          {!sparse && <span className="flex items-center gap-2 text-zinc-400"><i className="h-3 w-0.5 bg-zinc-100" />{t("weak.baseline")}</span>}
          <button className={link} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t(sparse ? "weak.hide" : "weak.less") : t("weak.all", { count: results.length })}
            <ChevronDown className={cn("size-3.5", all && "rotate-180")} />
          </button>
        </div>}
      </Card>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3 text-xs text-zinc-400">
        <details className="max-w-full open:w-full">
          <summary className="flex cursor-pointer items-center gap-1.5 hover:text-blue-300"><CircleHelp className="size-4" />{t("weak.method")}</summary>
          <div className="mt-3 space-y-2 leading-relaxed"><p>{t("weak.compare")}</p><p>{t("weak.explain")}</p><p>{t("weak.estimate")}</p></div>
        </details>
        {(data.untagged > 0 || data.unrated > 0) &&
          <span>{t("weak.excluded", { untagged: data.untagged, unrated: data.unrated })}</span>}
      </div>
      {current && <Evidence topic={current} name={title(current.tag)} close={() => setSelected(undefined)} />}
    </>
  );
}

export function WeakTopicsPage() {
  const { t } = useTranslation(["training", "shell"]);
  const [days, setDays] = useState(30);
  const { query, rows } = useProblemSnapshot();
  const activity = useQuery({
    queryKey: queryKeys.topicActivity,
    queryFn: ({ signal }) => trpc.findProblems.topicActivity.query(undefined, { signal }),
    staleTime: trainingStaleTime,
    retry: false
  });
  const data = useMemo(() => rows && activity.data && compareTopics(rows, activity.data,
    days ? Date.now() - days * 86_400_000 : 0), [rows, activity.data, activity.dataUpdatedAt, days]);
  const title = t("shell:nav.weakTopics");
  return (
    <main className="mx-auto w-full max-w-[904px] px-4 py-7 sm:px-8 sm:py-9">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <label className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs focus-within:ring-2 focus-within:ring-blue-400">
          <CalendarDays className="size-4 text-zinc-400" />
          <select aria-label={t("weak.period")} className="h-9 cursor-pointer bg-zinc-950 outline-none" value={days} onChange={event => setDays(Number(event.target.value))}>
            {[7, 14, 30, 90].map(value => <option key={value} value={value}>{t("weak.days", { days: value })}</option>)}
            <option value={0}>{t("weak.allTime")}</option>
          </select>
        </label>
      </div>
      <TrainingQueryNotice query={{ ...query, isPartial: !rows }} label={title} />
      <TrainingQueryNotice query={{ ...activity, isPartial: !activity.data }} label={t("weak.period")} />
      {data && <Comparison key={days} data={data} widen={days ? () => setDays(0) : undefined} />}
    </main>
  );
}
