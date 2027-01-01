import { useUsage } from "./usage.js";
import type { RecapSubmission } from "@icpc-trainer/api";
import { Check, ChevronDown, ChevronUp, Clock3, ExternalLink, Play, X } from "lucide-react";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "./components/ui.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { judgeDisplayLabels } from "./JudgeDisplay.js";
import { JournalAction, RecapJournal } from "./RecapJournal.js";
import { cn } from "./lib.js";
import { dateInput, dayStart, groupAttempts, problemCounts, submissionUrl, weekStart, type TimelineEvent } from "./recapModel.js";
import { useProblemStatusMutation } from "./useProblemStatusMutation.js";
import { VerdictIcon } from "./VerdictIcon.js";
import "./contestTimeline.css";
import "./recap.css";

function Status({ problem: p }: { problem: RecapSubmission }) {
  const { t } = useTranslation("recap");
  const { t: up } = useTranslation("upsolving");
  const save = useProblemStatusMutation();
  if (p.solved) return <span className="text-xs text-zinc-400">{t("solvedProfile")}</span>;
  if (!p.editable) return <span className="text-xs text-zinc-400">{t("unavailable")}</span>;
  const params = { problem: p.problem || p.problemId };
  return <div className="inline-flex items-center gap-1" role="group" aria-label={up("actionsFor", params)}>
    {(["in_progress", "review_later"] as const).map(value => {
      const active = p.manual === value;
      const progress = value === "in_progress";
      const Icon = progress ? Play : Clock3;
      const label = up(progress ? "status.inProgress" : "status.reviewLater");
      const action = up(active ? "actions.standard" : progress ? "actions.inProgress" : "actions.reviewLater", params);
      return <Button key={value} type="button" variant="ghost" disabled={save.isPending} aria-pressed={active}
        aria-label={active ? label + " · " + action : action} title={action}
        className={cn("gap-1.5 border border-zinc-700 px-3 text-xs text-zinc-300", active && (progress ?
          "border-blue-400/50 bg-blue-400/15 text-blue-300 hover:bg-blue-400/20" : "border-violet-400/50 bg-violet-400/15 text-violet-300 hover:bg-violet-400/20"))}
        onClick={() => save.mutate({ feature: "recap", judge: p.judge, problemJudgeId: p.problemId, status: active ? null : value })}>
        <Icon size={15} />{label}
      </Button>;
    })}
  </div>;
}

const submissionTime = (time: number, locale: string) =>
  new Date(time).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" });

function SubmissionDetail({ event }: { event: TimelineEvent }) {
  const { t } = useTranslation("recap");
  const { t: contests } = useTranslation("contests");
  const { locale } = useLocale();
  const observe = useUsage();
  const { row, handles } = event;
  const href = submissionUrl(row);
  const name = row.problem || row.problemId;
  return <section aria-label={t("submission")} className="recap-detail">
    <div className="min-w-0" aria-live="polite" aria-atomic="true">
      <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-start">
        <span className="recap-verdict" data-verdict={row.status}>
          <VerdictIcon verdict={row.status} />{contests(`verdict.${row.status}`)}
        </span>
        <h2 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
          {row.link ? <a onClick={() => observe({ event: "problem_launched", feature: "recap" })} href={row.link} target="_blank" rel="noreferrer" className="hover:text-blue-300 hover:underline">
            {name} <ExternalLink className="inline size-3.5 text-zinc-400" />
          </a> : name}
        </h2>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-zinc-400 sm:flex-col sm:items-start">
        <span className="text-zinc-300 [overflow-wrap:anywhere]">{handles}</span>
        <time dateTime={new Date(row.time).toISOString()}>{submissionTime(row.time, locale)}</time>
        <span className="[overflow-wrap:anywhere]">{judgeDisplayLabels[row.judge]} {href ?
          <a href={href} target="_blank" rel="noreferrer" className="text-blue-300 hover:underline">#{row.id}</a> :
          <span>#{row.id}</span>}</span>
      </div>
    </div>
    <Status problem={row} />
  </section>;
}

export interface WeekEdge {
  loading: boolean;
  error: boolean;
  load: () => void;
}

function dayInView(container: HTMLElement) {
  const days = container.querySelectorAll<HTMLElement>("[data-day]");
  if (container.scrollTop + container.clientHeight >= container.scrollHeight - 1 && container.scrollTop > 0) {
    return Number(days[days.length - 1]!.dataset.day);
  }
  // Switch when the incoming date occupies most of the sticky row.
  const threshold = container.scrollTop + (container.querySelector<HTMLElement>(".recap-day")?.offsetHeight ?? 0) / 2;
  let first = 0;
  let end = days.length;
  while (first + 1 < end) {
    const middle = Math.floor((first + end) / 2);
    if (days[middle]!.offsetTop <= threshold) first = middle;
    else end = middle;
  }
  return Number(days[first]!.dataset.day);
}

function stickyHeight(point: HTMLElement) {
  return point.closest(".recap-run")!.querySelector("h3")!.offsetHeight +
    point.closest("[data-day]")!.querySelector("header")!.offsetHeight;
}

// Scrolling changes the calendar highlight. Leave previously loaded weeks alone.
const WeekRows = memo(function WeekRows({ week, events, selected, select, showHint, renderRows }: {
  week: number; events: TimelineEvent[]; selected: string | undefined;
  select: (key: string) => void; showHint: boolean; renderRows: boolean;
}) {
  const { t } = useTranslation("recap");
  const { t: contests } = useTranslation("contests");
  const { locale } = useLocale();
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" });
  const fullDate = new Intl.DateTimeFormat(locale, { weekday: "long", month: "short", day: "numeric", year: "numeric" });

  const renderPoint = ({ key, row, handles }: TimelineEvent) => {
    const text = t("point", { problem: row.problem || row.problemId, handles, id: row.id,
      time: timestamp.format(row.time), verdict: contests(`verdict.${row.status}`) });
    return <button key={key} className="recap-point"
      aria-label={text} aria-pressed={key === selected} tabIndex={key === selected ? 0 : -1}
      onClick={() => select(key)}>
      <time dateTime={new Date(row.time).toISOString()}>{clock.format(row.time)}</time>
      <span className="recap-node"><VerdictIcon verdict={row.status} /></span>
      <span className="recap-code" data-verdict={row.status}>
        <span className="hidden md:inline">{contests(`verdict.${row.status}`)}</span>
        <span className="font-mono md:hidden">{row.status}</span>
      </span>
      <span className="recap-handle" title={handles}>{handles}</span>
    </button>;
  };

  const renderDay = ([day, submissions]: [number, TimelineEvent[]]) => {
    const runs = groupAttempts(submissions);
    // Keep the day offsets and scrollbar stable without mounting distant buttons.
    if (!renderRows) return <div key={day} data-day={day} aria-hidden="true"
      style={{ height: `calc(var(--day) + ${submissions.length + runs.length} * var(--row))` }} />;
    const solved = problemCounts(submissions).accepted;
    return <div key={day} data-day={day}>
      <header className="recap-day">
        <time dateTime={dateInput(day)}>{fullDate.format(day)}</time>
        <div className="recap-progress">
          <span>{t("submissions", { count: submissions.length })}</span>
          <strong><Check size={15} strokeWidth={3} />{t("dailySolved", { count: solved })}</strong>
        </div>
      </header>
      {runs.map(({ attempts }) => {
        const first = attempts[0]!;
        const name = first.row.problem || first.row.problemId;
        const acceptance = attempts.find(({ row }) => row.status === "AC");
        return <div key={first.key} className="recap-run">
          <h3>
            <span className="recap-problem" title={name}>{name}</span>
            {acceptance && <JournalAction row={acceptance.row} />}
            {attempts.length > 1 && <span className="recap-count" title={t("submissions", { count: attempts.length })}>×{attempts.length}</span>}
          </h3>
          {attempts.map(renderPoint)}
        </div>;
      })}
    </div>;
  };

  const days = Map.groupBy(events, event => dayStart(event.row.time));
  const range = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" });
  return <div data-week={week}>
    {days.size ? [...days].map(renderDay) : <div data-day={week} role="status" className="py-5 text-center text-sm text-zinc-300">
      <p className="mb-1 font-medium">{range.formatRange(week, dayStart(week, 6))}</p>
      <p>{t("emptyWeek")}</p>
      {showHint && <p className="mt-1 text-xs text-zinc-400">{t("sync")}</p>}
    </div>}
  </div>;
});

export function RecapTimeline({ pages, older, newer, onWeek }: {
  pages: { week: number; events: TimelineEvent[] }[];
  older: WeekEdge | undefined;
  newer: WeekEdge | undefined;
  onWeek: (week: number) => void;
}) {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  const { locale } = useLocale();
  const track = useRef<HTMLDivElement>(null);
  const events = useMemo(() => pages.flatMap(page => page.events), [pages]);
  const [pinned, pin] = useState(() => events.at(-1)?.key);
  const [scrollDay, setScrollDay] = useState<number>();
  const browsing = scrollDay !== undefined;
  const lastTop = useRef(0);
  const manualScroll = useRef(false);
  const revealPage = useRef<"older" | "newer" | null>(null);
  const lastWheel = useRef(-Infinity);
  const firstWeek = pages[0]!.week;
  const lastWeek = pages.at(-1)!.week;
  const previousFirst = useRef(firstWeek);
  const pinnedIndex = useMemo(() => events.findIndex(event => event.key === pinned), [events, pinned]);
  const index = pinnedIndex < 0 ? events.length - 1 : pinnedIndex;
  const current = events[index];
  const currentDay = scrollDay ?? (current ? dayStart(current.row.time) : firstWeek);
  const week = weekStart(currentDay);
  const active = pages.findIndex(page => page.week === week);
  const visible = pages[active]?.events ?? [];
  const selectedWeek = current && weekStart(current.row.time);
  // Overscan in submissions rather than weeks, so sparse weeks fill tall screens.
  let from = active;
  let through = active;
  for (let n = 0; from > 0 && n < 48;) n += pages[--from]!.events.length;
  for (let n = 0; through + 1 < pages.length && n < 48;) n += pages[++through]!.events.length;
  const pendingMove = useRef<"keyboard" | "day" | "button" | null>(null);
  const byDay = Map.groupBy(visible, event => dayStart(event.row.time));
  const { accepted, attempted } = problemCounts(visible);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const calendarDate = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const compactDate = new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric" });

  useLayoutEffect(() => onWeek(week), [week, onWeek]);

  const select = useCallback((key: string) => {
    revealPage.current = null;
    manualScroll.current = false;
    setScrollDay(undefined);
    pin(key);
  }, []);

  const request = (edge?: WeekEdge) => {
    if (edge && !edge.loading && !edge.error) edge.load();
  };

  const followScroll = (container: HTMLDivElement) => {
    // Ignore scroll events caused by revealing a selection or inserting older rows.
    const delta = container.scrollTop - lastTop.current;
    if (!delta) return;
    lastTop.current = container.scrollTop;
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    // Growing the viewport clamps scrollTop at the new bottom. This isn't an
    // upward gesture, even when a short week now fits entirely on screen.
    if (delta < 0 && remaining <= 1) return;
    revealPage.current = null;
    manualScroll.current = true;
    setScrollDay(dayInView(container));
    if (delta < 0 && container.scrollTop <= 64) request(older);
    if (delta > 0 && remaining <= 64) request(newer);
  };

  // Keep the same rows in place when scrolling. Explicit loads instead reveal
  // the adjoining page, including when the list was too short to scroll.
  useLayoutEffect(() => {
    const container = track.current!;
    if (previousFirst.current !== firstWeek) {
      const anchor = container.querySelector<HTMLElement>(`[data-week="${previousFirst.current}"]`)!;
      const added = anchor.offsetTop - container.querySelector<HTMLElement>("[data-week]")!.offsetTop;
      container.scrollTop = revealPage.current === "older" ? Math.max(0, anchor.offsetTop - container.clientHeight) :
        container.scrollTop + added;
      previousFirst.current = firstWeek;
    } else if (revealPage.current === "newer") {
      container.scrollTop = container.querySelector<HTMLElement>(`[data-week="${lastWeek}"]`)!.offsetTop;
    }
    lastTop.current = container.scrollTop;
    if (revealPage.current) {
      manualScroll.current = true;
      setScrollDay(dayInView(container));
      revealPage.current = null;
    }
  }, [firstWeek, lastWeek]);

  useLayoutEffect(() => {
    const container = track.current!;
    const point = container.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!point) return;
    // Select first: Home/End can target a week that did not have mounted rows.
    const via = pendingMove.current;
    pendingMove.current = null;
    if (via === "keyboard") point.focus({ preventScroll: true });
    if (via === "day") container.scrollTop = point.offsetTop - stickyHeight(point);
    const reveal = () => {
      // A resize callback can run after a scroll but before React commits it.
      if (manualScroll.current) {
        if (container.scrollHeight > container.clientHeight) setScrollDay(dayInView(container));
        return;
      }
      const bounds = container.getBoundingClientRect();
      const mark = point.getBoundingClientRect();
      const top = bounds.top + stickyHeight(point);
      if (mark.top < top) container.scrollTop += mark.top - top;
      else if (mark.bottom > bounds.bottom) container.scrollTop += mark.bottom - bounds.bottom + 8;
      lastTop.current = container.scrollTop;
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [current?.key, browsing]);

  const move = (nextIndex: number, via: "keyboard" | "day" | "button" = "button") => {
    const next = events[nextIndex];
    if (!next || (next.key === current?.key && !browsing)) return;
    pendingMove.current = via;
    select(next.key);
  };

  const jumpToDay = (day: number) => {
    move(events.findIndex(event => dayStart(event.row.time) === day), "day");
  };

  const renderEdge = (edge: WeekEdge | undefined, before: boolean) => {
    if (!edge) return null;
    const Icon = before ? ChevronUp : ChevronDown;
    return <button className="recap-load" disabled={edge.loading} onClick={() => {
      revealPage.current = before ? "older" : "newer";
      edge.load();
    }} aria-live="polite">
      <Icon size={15} />
      {edge.loading ? common("loading") : edge.error ? common("retry") : t(before ? "loadOlder" : "loadNewer")}
    </button>;
  };

  return <section className="ct-chart recap-chart">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 sm:px-5">
      <div className="flex flex-col gap-1 text-xs text-zinc-300 min-[410px]:flex-row min-[410px]:gap-3 sm:gap-4">
        <span className="inline-flex items-center gap-1.5"><Check size={14} strokeWidth={3} className="text-[#86e0bb]" />{accepted} {t("accepted")}</span>
        <span className="inline-flex items-center gap-1.5"><X size={14} strokeWidth={3} className="text-rose-300" />{attempted} {t("attempted")}</span>
      </div>
      <div className="flex items-center gap-1 sm:gap-2">
        <RecapJournal />
        {current && <>
          <span className="mr-1 text-xs font-medium tabular-nums text-zinc-300">
            <span className="max-sm:sr-only">{t("position", { index: index + 1, total: events.length })}</span>
            <span className="sm:hidden" aria-hidden="true">{index + 1} / {events.length}</span>
          </span>
          <Button variant="secondary" className="size-8 p-0" aria-label={t("earlier")} disabled={index === 0} onClick={() => move(index - 1)}><ChevronUp size={16} /></Button>
          <Button variant="secondary" className="size-8 p-0" aria-label={t("later")} disabled={index === events.length - 1} onClick={() => move(index + 1)}><ChevronDown size={16} /></Button>
        </>}
      </div>
    </div>
    <div className="recap-body">
      <div className="recap-days" role="group" aria-label={t("jumpDay")}>
        {Array.from({ length: 7 }, (_, i) => {
          const day = dayStart(week, i);
          const date = new Date(day);
          const count = byDay.get(day)?.length ?? 0;
          const description = date.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" }) +
            " · " + t("submissions", { count });
          return <button key={day} disabled={!count} aria-current={currentDay === day ? "date" : undefined}
            aria-label={description} title={description} onClick={() => jumpToDay(day)}>
            <span>{weekday.format(day)}</span>
            <time dateTime={dateInput(day)} className="font-semibold">
              <span className="hidden sm:inline">{calendarDate.format(day)}</span>
              <span className="sm:hidden">{compactDate.format(day)}</span>
            </time>
          </button>;
        })}
      </div>
      <div ref={track} className="recap-line" role="group" aria-label={t("timeline")}
        onScroll={event => followScroll(event.currentTarget)}
        onWheel={event => {
          const line = event.currentTarget;
          if (!event.deltaY || line.scrollHeight > line.clientHeight) return;
          // Short weeks have no scroll event. Load once per wheel gesture.
          const elapsed = event.timeStamp - lastWheel.current;
          lastWheel.current = event.timeStamp;
          if (elapsed < 250) return;
          const edge = event.deltaY < 0 ? older : newer;
          if (!edge || edge.error || edge.loading) return;
          revealPage.current = event.deltaY < 0 ? "older" : "newer";
          edge.load();
        }}
        onKeyDown={e => {
          if (!(e.target instanceof HTMLButtonElement) || !e.target.matches(".recap-point")) return;
          const offsets: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -index, End: events.length - 1 - index };
          if (!Object.hasOwn(offsets, e.key)) return;
          e.preventDefault();
          move(index + offsets[e.key]!, "keyboard");
        }}>
        {renderEdge(older, true)}
        {pages.map((page, i) => <WeekRows key={page.week} week={page.week} events={page.events}
          renderRows={(i >= from && i <= through) || selectedWeek === page.week}
          selected={selectedWeek === page.week ? current?.key : undefined}
          select={select} showHint={!current} />)}
        {renderEdge(newer, false)}
      </div>
      {current && <SubmissionDetail event={current} />}
    </div>
  </section>;
}
