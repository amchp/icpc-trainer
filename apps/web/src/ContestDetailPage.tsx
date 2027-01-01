import { useFeatureView, useUsage } from "./usage.js";
import "./i18n/registerContestDetailResources.js";
import type { ContestRun, TimelineProblem, UpsolvingContestRow } from "@icpc-trainer/api";
import { isJudgeProvider, summarizeSolveTimes } from "@icpc-trainer/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, ExternalLink, TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { queryKeys, tablePreview, trainingStaleTime } from "./queryKeys.js";
import { VerdictIcon } from "./VerdictIcon.js";
import { Select } from "./components/ui.js";
import { SolveCountFilter } from "./SolveCountFilter.js";
import { trpc } from "./trpc.js";
import "./contestTimeline.css";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}`;

type Attempt = NonNullable<TimelineProblem["attempts"]>[number];
const failures = ["WA", "TLE", "RTE", "MLE"] as const;

// Keep each timestamp on the time axis. Use the space below and above it
// for collisions, reserving the center for the first acceptance.
function placeAttempts(problem: TimelineProblem, duration: number, width: number) {
  const attempts = [...(problem.attempts ?? [])];
  if (problem.elapsed !== null && !attempts.some(a => a.verdict === "AC" && a.elapsed === problem.elapsed)) {
    attempts.push({ elapsed: problem.elapsed, verdict: "AC" });
    attempts.sort((a, b) => a.elapsed - b.elapsed);
  }
  const solve = attempts.find(a => a.verdict === "AC" && a.elapsed === problem.elapsed);
  const scale = width / duration;
  function layout(step: number) {
    const lastX: number[] = [];
    const marks = attempts.map(attempt => {
      const x = attempt.elapsed * scale;
      const nearSolve = solve && Math.abs(attempt.elapsed - solve.elapsed) * scale < step;
      let lane = attempt !== solve && nearSolve ? 1 : 0;
      while (x - (lastX[lane] ?? -Infinity) < step) lane++;
      lastX[lane] = x;
      const offset = lane % 2 ? (lane + 1) / 2 : -lane / 2;
      return { ...attempt, y: offset * step };
    });
    return { marks, lanes: lastX.length };
  }
  const regular = layout(15);
  const dense = regular.lanes > 3;
  const { marks, lanes } = dense ? layout(11) : regular;
  return { marks, dense, lanes };
}

function AttemptTooltip({ elapsed, verdict }: Attempt) {
  const { t } = useTranslation("contests");
  const tip = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = tip.current;
    const anchor = element?.parentElement?.getBoundingClientRect();
    if (!element || !anchor) return;
    const { width, height } = element.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8));
    element.style.left = `${left - anchor.left}px`;
    element.style[anchor.top < height + 14 ? "top" : "bottom"] = "calc(100% + 6px)";
  }, [elapsed, verdict]);
  return (
    <span ref={tip} role="tooltip" className="ct-tooltip">
      <VerdictIcon verdict={verdict} />
      <span>{t(`verdict.${verdict}`)}</span>
      <strong>{clock(elapsed)}</strong>
    </span>
  );
}

function compareGroups(problem: TimelineProblem, groups: ContestRun["bySolved"]) {
  const stats = groups.map(group => group.stats[problem.index]!);
  return {
    ...problem,
    known: groups.reduce((sum, group) => sum + group.peers, 0),
    solves: stats.reduce((sum, stat) => sum + stat.solves, 0),
    ...summarizeSolveTimes(stats.flatMap(stat => stat.times))
  };
}

function Track({ problem, duration, peers, groups, href }: {
  href: string;
  problem: TimelineProblem; duration: number; peers: number; groups: ContestRun["bySolved"];
}) {
  const { t } = useTranslation("contests");
  const p = groups.length ? compareGroups(problem, groups) : problem;
  const track = useRef<HTMLDivElement>(null);
  const observe = useUsage();
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const element = track.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { marks, dense, lanes } = placeAttempts(p, duration, width);
  const [hovered, setHovered] = useState<number | null>(null);
  const touch = useRef(false);
  useEffect(() => {
    if (hovered === null || !touch.current) return;
    const dismiss = () => setHovered(null);
    const timer = window.setTimeout(dismiss, 3500);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [hovered]);
  const labels = marks.map(a => `${t(`verdict.${a.verdict}`)} · ${clock(a.elapsed)}`);
  const position = (seconds: number) => `${seconds / duration * 100}%`;
  const gap = p.elapsed !== null && p.median !== null ? p.elapsed - p.median : null;
  const delta = gap === null ? "" : t("minutes", { value: (gap > 0 ? "+" : "") + Math.round(gap / 60) });
  const midpoint = p.elapsed !== null && p.median !== null ? (p.elapsed + p.median) / 2 : null;
  const nearLabel = marks.filter(m => midpoint !== null && Math.abs(m.elapsed - midpoint) * width / duration < 31);
  const labelBelow = nearLabel.some(m => m.y < 0);
  const labelFits = !labelBelow || !nearLabel.some(m => m.y > 0);
  const onlyYou = peers > 0 && problem.known === peers && problem.solves === 0 && problem.solved;
  const status = p.elapsed !== null ? "" : p.solved === null ? t("unknown") : p.solved ? t("untimed") : t("unsolved");
  const summary = [
    p.elapsed === null ? status : t("yourTime", { time: clock(p.elapsed) }),
    p.median !== null ? t("medianTime", { time: clock(p.median) }) : t("noMedian"),
    t("timed", { count: p.timed }), delta
  ].filter(Boolean).join(" · ");
  return (
    <a className="ct-row group" href={href} target="_blank" rel="noopener noreferrer" title={summary}
      onClick={event => {
        if (!event.defaultPrevented) observe({ event: "problem_launched", feature: "contest_review" });
      }}>
      <div className="ct-name">
        <span className="font-mono text-zinc-400">{p.index}</span>
        <div>
          <span className="underline-offset-4 group-hover:underline group-focus-visible:underline">{p.name}</span>
          {status && <small>{status}</small>}
          {onlyYou && <small>{t("onlyYou")}</small>}
        </div>
      </div>
      <div ref={track} className={dense ? "ct-track ct-dense" : "ct-track"} role="img"
        aria-label={[summary, ...labels].join(" · ")}
        style={lanes > 5 ? { minHeight: (2 * Math.floor(lanes / 2) + 1) * 11 + 4 } : undefined}>
        {p.q1 !== null && p.q3 !== null && p.timed > 1 &&
          <i className="ct-range" style={{ left: position(p.q1), width: position(p.q3 - p.q1) }} />}
        {gap !== null && p.median !== null && p.elapsed !== null &&
          <span className="ct-gap" style={{ left: position(Math.min(p.median, p.elapsed)), width: position(Math.abs(gap)) }}>
            {labelFits && <span className={labelBelow ? "ct-below" : undefined}>{delta}</span>}
          </span>}
        {p.median !== null && <i className="ct-tick" style={{ left: position(p.median) }} />}
        {marks.map(({ elapsed, verdict, y }, i) => (
          <span key={i} className="ct-mark" title="" style={{ left: position(elapsed), marginTop: y }}
            onPointerDown={event => { touch.current = event.pointerType === "touch"; }}
            onClick={event => {
              if (touch.current) {
                event.preventDefault();
                setHovered(i);
              }
            }}
            onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
            <VerdictIcon verdict={verdict} />
            {hovered === i && <AttemptTooltip elapsed={elapsed} verdict={verdict} />}
          </span>
        ))}
      </div>
      <div className="ct-rate">
        {p.known ? <><strong>{p.solves}</strong> / {p.known}</> : "—"}
        {p.solves !== p.timed && <small>{t("timed", { count: p.timed })}</small>}
      </div>
    </a>
  );
}

export function ContestTimeline({ run, duration, contestLink }: {
  run: ContestRun; duration: number; contestLink: string;
}) {
  const { t } = useTranslation("contests");
  const observe = useUsage();
  const [selected, setSelected] = useState<number[]>([]);
  const [field, setField] = useState<"all" | "original" | "virtual">("all");
  const original = run.qojOriginal;
  const originalCount = original?.reduce((sum, group) => sum + group.peers, 0) ?? 0;
  const bySolved = !original || field === "virtual" ? run.bySolved
    : field === "original" ? original : [...original, ...run.bySolved];
  const peers = !original || field === "virtual" ? run.peers
    : field === "original" ? originalCount : originalCount + run.peers;
  const groups = bySolved.filter(group => selected.includes(group.total));
  const verdicts = new Set(run.problems.flatMap(p => p.attempts?.map(a => a.verdict) ?? []));
  const timed = run.problems.filter(p => p.elapsed !== null);
  const rest = run.problems.filter(p => p.elapsed === null);
  const ticks = Array.from({ length: 6 }, (_, i) => clock(Math.round(duration * i / 5)));
  const renderRow = (problem: TimelineProblem) =>
    <Track key={problem.index} problem={original && field !== "virtual" ? compareGroups(problem, bySolved) : problem}
      duration={duration} peers={peers} groups={groups}
      href={problem.link ?? `${contestLink.replace(/\/$/, "")}/problem/${encodeURIComponent(problem.index)}`} />;
  return (
    <section className="mt-7">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-semibold">{run.profile} · {t(run.virtual ? "virtual" : "official")}</h2>
          <p className="mt-1 text-sm text-zinc-400">
            {t("solvedCount", { count: run.problems.filter(p => p.solved).length, total: run.problems.length })}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-zinc-400">
            {t("compareWith")}
            {original && (
              <div className="relative max-w-full">
                <Select value={field} aria-label={t("compareWith")}
                  className="h-9 w-auto max-w-full cursor-pointer appearance-none rounded-lg py-0 pr-9 font-medium"
                  onChange={event => {
                    const value = event.currentTarget.value;
                    if (value !== "all" && value !== "original" && value !== "virtual") return;
                    observe({ event: "comparison_changed" });
                    setField(value);
                    setSelected([]);
                  }}>
                  <option value="all">{t("allParticipants", { count: originalCount + run.peers })}</option>
                  <option value="original">{t("originalTeams", { count: originalCount })}</option>
                  <option value="virtual">{t("virtualParticipants", { count: run.peers })}</option>
                </Select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-zinc-500" />
              </div>
            )}
            <SolveCountFilter run={run} bySolved={bySolved} selected={selected} onChange={next => {
              if (next.join() !== selected.join()) observe({ event: "comparison_changed" });
              setSelected(next);
            }} />
          </div>
        </div>
        <div className="ct-key">
          <div>
            <span title={t("yourSolve")}><VerdictIcon verdict="AC" /><span className="ct-ac-label">{t("yourSolve")}</span></span>
            {failures.filter(v => verdicts.has(v)).map(v =>
              <span key={v} title={t(`verdict.${v}`)}><VerdictIcon verdict={v} />{v}</span>
            )}
          </div>
          <div>
            <span><i className="ct-tick" />{t("median")}</span>
            <span><i className="ct-range" />{t("range")}</span>
          </div>
        </div>
      </div>
      {run.comparison === "friends" && (
        <p role="note" className="mb-3 flex items-start gap-2 text-xs leading-5 text-zinc-300">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden="true" />
          {t("friendsNote")}
        </p>
      )}
      <div className="ct-chart">
        <div className="ct-row ct-head">
          <span>{t("solveOrder")}</span>
          <div className="ct-axis">{ticks.map((tick, i) => <span key={i}>{tick}</span>)}</div>
          <span className="text-right">{t(run.comparison === "friends" ? "friendsSolved" : "peersSolved")}</span>
        </div>
        {timed.map(renderRow)}
        {rest.length > 0 && <div className="border-y border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">{t("noTime")}</div>}
        {rest.map(renderRow)}
      </div>
      <p className="mt-3 text-xs leading-5 text-zinc-400">
        {run.comparison !== "friends" && t(run.comparison === "qoj" ? "qojNote" : "fieldNote")} {t("clockNote")} {t("rateNote")}
      </p>
    </section>
  );
}

function ContestHeading({ name, link }: { name: string; link: string }) {
  return (
    <h1 className="mt-5 text-2xl font-semibold tracking-tight">
      <a className="hover:underline" href={link} target="_blank" rel="noreferrer">
        {name} <ExternalLink className="inline size-4 text-zinc-400" aria-hidden="true" />
      </a>
    </h1>
  );
}

export function ContestDetail({ judge, judgeId }: { judge: "codeforces" | "qoj"; judgeId: string }) {
  const { t } = useTranslation("contests");
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...queryKeys.contestDetail, judge, judgeId],
    queryFn: async ({ signal }) => {
      const detail = await trpc.contestFinder.detail.query({ judge, judgeId }, { signal, context: { skipBatch: true } });
      // Refresh the personal comparison counts on the next Problems visit.
      if (!signal.aborted && (judge === "qoj" || Number(judgeId) >= 100000)) {
        await client.cancelQueries({ queryKey: queryKeys.problemSnapshot });
        void client.invalidateQueries({ queryKey: queryKeys.problemSnapshot });
      }
      return detail;
    },
    staleTime: trainingStaleTime,
    refetchOnWindowFocus: false,
    retry: false
  });
  const observe = useUsage();
  useFeatureView(query.data?.timeline.state === "ready" || query.data?.catalog.length ? "contest_review" : null,
    judge + "/" + judgeId);
  if (query.isPending) {
    // Navigation from the table can show the contest immediately, even on
    // the first visit while the judge is still preparing the standings.
    type Summary = { contests: readonly UpsolvingContestRow[] };
    const summary = client.getQueryData<Summary>(queryKeys.upsolvingContests)
      ?? client.getQueryData<Summary>([...queryKeys.upsolvingContests, tablePreview]);
    const contest = summary?.contests.find(c => c.judge === judge && c.judgeId === judgeId);
    return (
      <>
        {contest && <ContestHeading name={contest.name} link={contest.link} />}
        <p role="status" className="mt-8 text-zinc-400">{t("loading")}</p>
      </>
    );
  }
  if (query.isError) return <p role="alert" className="mt-8">{t("detailError")}</p>;
  const { name, link, timeline, catalog } = query.data;
  return (
    <>
      <ContestHeading name={name} link={link} />
      {judge === "qoj" && (
        <div className="my-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {(["submissions", "standings"] as const).map(tab => (
            <a key={tab} href={`https://qoj.ac/contest/${encodeURIComponent(judgeId)}/${tab}`}
              target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-blue-300 hover:underline">
              {t(`qoj.${tab}`)} <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
      {timeline.state === "ready" ? (
        <>
          {timeline.runs.map((run, i) => <ContestTimeline key={`${judgeId}-${run.profile}-${i}`} run={run} duration={timeline.duration} contestLink={link} />)}
          <p className="mt-5 text-sm text-zinc-300">{t("review")}</p>
        </>
      ) : (
        <>
          <p className="my-5 text-zinc-400" role="status">{t(judge === "qoj" && timeline.state === "unavailable" ? "totals" : timeline.state)}{" "}
            {(timeline.state === "unavailable" || timeline.state === "totals") && <button className="underline" disabled={query.isFetching}
              onClick={() => void query.refetch()}>{t("retry")}</button>}
          </p>
          {catalog.length > 0 && (
            <>
              <p className="mb-3 text-sm text-zinc-400">{t("progressNote")}</p>
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_4rem] rounded-xl border border-zinc-800 text-sm sm:grid-cols-[minmax(0,1fr)_10rem_8rem]">
                <div className="col-span-full grid grid-cols-subgrid items-center px-3 py-3 text-xs text-zinc-400">
                  <span>{t("problem")}</span>
                  <span>{t("profiles")}</span>
                  <span className="text-right">{t("reported")}</span>
                </div>
                {catalog.map(p => <a key={p.link} onClick={() => observe({ event: "problem_launched", feature: "contest_review" })} href={p.link} target="_blank" rel="noopener noreferrer"
                  aria-label={`${p.name} · ${t(p.progress ?? "noRecord")} · ${t("reported")} ${p.solves}`}
                  className="group col-span-full grid grid-cols-subgrid items-center border-t border-zinc-800 px-3 py-3">
                  <span className="break-words pr-2 underline-offset-4 group-hover:underline group-focus-visible:underline">{p.name}</span>
                  <span className={p.progress === "accepted" ? "text-emerald-300" : "text-zinc-400"}>
                    {t(p.progress ?? "noRecord")}
                  </span>
                  <span className="text-right font-mono">{p.solves}</span>
                </a>)}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

export function ContestDetailPage() {
  const { judge, judgeId } = useParams({ from: "/app/contests/$judge/$judgeId" });
  const { t } = useTranslation("contests");
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-8">
      <Link to="/contests" search={{ participation: "participated" }} className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-zinc-100">
        <ArrowLeft className="size-4" />{t("title")}
      </Link>
      {isJudgeProvider(judge) ? <ContestDetail judge={judge} judgeId={judgeId} /> : <p>{t("detailError")}</p>}
    </main>
  );
}
