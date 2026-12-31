import type { RecapSubmission } from "@icpc-trainer/api";
import { Check, ChevronDown, ChevronUp, Clock3, ExternalLink, Play, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "./components/ui.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { judgeDisplayLabels } from "./JudgeDisplay.js";
import { cn } from "./lib.js";
import { dayStart, groupAttempts, problemCounts, submissionUrl, timelineEvents, type TimelineEvent } from "./recapModel.js";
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
        onClick={() => save.mutate({ judge: p.judge, problemJudgeId: p.problemId, status: active ? null : value })}>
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
  const { row, handles } = event;
  const href = submissionUrl(row);
  const name = row.problem || row.problemId;
  return <section aria-label={t("submission")} className="recap-detail">
    <div className="min-w-0" aria-live="polite" aria-atomic="true">
      <div className="flex flex-col items-start gap-2">
        <span className="recap-verdict" data-verdict={row.status}>
          <VerdictIcon verdict={row.status} />{contests(`verdict.${row.status}`)}
        </span>
        <h2 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
          {row.link ? <a href={row.link} target="_blank" rel="noreferrer" className="hover:text-blue-300 hover:underline">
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

// Map the full week onto the available scroll distance. Using the same
// scale for jumps and scrolling gives short days at either end room too.
function scrollScale(container: HTMLElement) {
  return container.scrollHeight ? (container.scrollHeight - container.clientHeight) / container.scrollHeight : 0;
}

function dayInView(container: HTMLElement) {
  const scale = scrollScale(container);
  if (!scale) return;
  const position = Math.max(0, container.scrollTop) / scale;
  let day: number | undefined;
  for (const start of container.querySelectorAll<HTMLElement>("[data-day]")) {
    if (start.offsetTop > position) break;
    day = Number(start.dataset.day);
  }
  return day;
}

export function RecapTimeline({ rows, week }: { rows: RecapSubmission[]; week: number }) {
  const { t } = useTranslation("recap");
  const { t: contests } = useTranslation("contests");
  const { locale } = useLocale();
  const track = useRef<HTMLDivElement>(null);
  const [pinned, pin] = useState("");
  const [scrollDay, setScrollDay] = useState<number>();
  const browsing = scrollDay !== undefined;
  const selectionTop = useRef(0);
  const events = timelineEvents(rows);
  const { accepted, attempted } = problemCounts(events);
  const groups = groupAttempts(events);
  const byDay = Map.groupBy(events, event => dayStart(event.row.time));
  const pinnedIndex = events.findIndex(event => event.key === pinned);
  const index = pinnedIndex < 0 ? events.length - 1 : pinnedIndex;
  const current = events[index];
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const currentDay = scrollDay ?? (current && dayStart(current.row.time));

  const select = (key: string) => {
    setScrollDay(undefined);
    pin(key);
  };

  const followScroll = (container: HTMLDivElement) => {
    // Setting scrollTop during navigation also dispatches a scroll event.
    if (!browsing && container.scrollTop === selectionTop.current) return;
    setScrollDay(dayInView(container));
  };

  // Keep the selected attempt below its sticky problem title.
  useLayoutEffect(() => {
    const container = track.current;
    const point = container?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!container || !point) return;
    const reveal = () => {
      if (browsing) {
        setScrollDay(dayInView(container));
        return;
      }
      const bounds = container.getBoundingClientRect();
      const mark = point.getBoundingClientRect();
      const titleHeight = point.parentElement!.querySelector("h3")!.offsetHeight;
      const top = bounds.top + titleHeight;
      if (mark.top < top) container.scrollTop += mark.top - top;
      else if (mark.bottom > bounds.bottom) container.scrollTop += mark.bottom - bounds.bottom + 8;
      selectionTop.current = container.scrollTop;
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [current?.key, events.length, browsing]);

  const move = (nextIndex: number, via: "keyboard" | "day" | "button" = "button") => {
    const next = events[nextIndex];
    const container = track.current;
    if (!next || !container) return;
    const point = container.querySelectorAll<HTMLButtonElement>(".recap-point")[nextIndex];
    if (point) {
      // Align the scroll position with the selected day when crossing a day
      // boundary. The next manual scroll then continues from that same day.
      if (via === "day" || nextIndex === 0 || nextIndex === events.length - 1 ||
          dayInView(container) !== dayStart(next.row.time)) {
        const titleHeight = point.parentElement!.querySelector("h3")!.offsetHeight;
        const target = point.offsetTop * scrollScale(container);
        const minimum = point.offsetTop + point.offsetHeight + 8 - container.clientHeight;
        const maximum = point.offsetTop - titleHeight;
        container.scrollTop = Math.max(minimum, Math.min(maximum, target));
        selectionTop.current = container.scrollTop;
      }
      if (via === "keyboard") point.focus({ preventScroll: true });
    }
    select(next.key);
  };

  const jumpToDay = (day: number) => {
    move(events.findIndex(event => dayStart(event.row.time) === day), "day");
  };

  const renderPoint = ({ key, row, handles }: TimelineEvent) => {
    const text = t("point", { problem: row.problem || row.problemId, handles, id: row.id,
      time: submissionTime(row.time, locale), verdict: contests(`verdict.${row.status}`) });
    return <button key={key} className="recap-point"
      aria-label={text} aria-pressed={key === current?.key} tabIndex={key === current?.key ? 0 : -1}
      onClick={() => select(key)}
      onKeyDown={e => {
        const offsets: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, Home: -index, End: events.length - 1 - index };
        if (!Object.hasOwn(offsets, e.key)) return;
        e.preventDefault();
        move(index + offsets[e.key]!, "keyboard");
      }}>
      <time dateTime={new Date(row.time).toISOString()}>{clock.format(row.time)}</time>
      <span className="recap-node"><VerdictIcon verdict={row.status} /></span>
      <span className="recap-code" data-verdict={row.status}>
        <span className="hidden sm:inline">{contests(`verdict.${row.status}`)}</span>
        <span className="font-mono sm:hidden">{row.status}</span>
      </span>
      <span className="recap-handle" title={handles}>{handles}</span>
    </button>;
  };

  if (!current) return <section role="status" className="ct-chart px-4 py-12 text-center text-sm text-zinc-300">
    {t("emptyWeek")}
    <p className="mt-1 text-xs text-zinc-400">{t("sync")}</p>
  </section>;

  return <section className="ct-chart">
    <div className="recap-days" role="group" aria-label={t("jumpDay")}>
      {Array.from({ length: 7 }, (_, i) => {
        const day = dayStart(week, i);
        const date = new Date(day);
        const count = byDay.get(day)?.length ?? 0;
        const description = date.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" }) +
          " · " + t("submissions", { count });
        return <button key={day} disabled={!count} aria-current={currentDay === day ? "date" : undefined}
          aria-label={description} title={description} onClick={() => jumpToDay(day)}>
          <span>{weekday.format(day)}</span> <strong>{date.getDate()}</strong>
        </button>;
      })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 sm:px-5">
      <div className="flex items-center gap-3 text-xs text-zinc-300 sm:gap-4">
        <span className="inline-flex items-center gap-1.5"><Check size={14} strokeWidth={3} className="text-[#86e0bb]" />{accepted} {t("accepted")}</span>
        <span className="inline-flex items-center gap-1.5"><X size={14} strokeWidth={3} className="text-rose-300" />{attempted} {t("attempted")}</span>
      </div>
      <div className="flex items-center gap-1 sm:gap-2">
        <span className="mr-1 text-xs font-medium tabular-nums text-zinc-300">
          <span className="max-sm:sr-only">{t("position", { index: index + 1, total: events.length })}</span>
          <span className="sm:hidden" aria-hidden="true">{index + 1} / {events.length}</span>
        </span>
        <Button variant="secondary" className="size-8 p-0" aria-label={t("earlier")} disabled={index === 0} onClick={() => move(index - 1)}><ChevronUp size={16} /></Button>
        <Button variant="secondary" className="size-8 p-0" aria-label={t("later")} disabled={index === events.length - 1} onClick={() => move(index + 1)}><ChevronDown size={16} /></Button>
      </div>
    </div>
    <div className="recap-body">
      <div ref={track} className="recap-line" role="group" aria-label={t("timeline")}
        onScroll={event => followScroll(event.currentTarget)}>
        {groups.map(({ day, attempts }, i) => {
          const first = attempts[0]!;
          const name = first.row.problem || first.row.problemId;
          return <div key={first.key} className="recap-run" data-day={groups[i - 1]?.day === day ? undefined : day}>
            <h3>
              <span className="recap-date">{weekday.format(day)} {new Date(day).getDate()}</span>
              <span className="recap-problem" title={name}>{name}</span>
              {attempts.length > 1 && <span className="recap-count" title={t("submissions", { count: attempts.length })}>×{attempts.length}</span>}
            </h3>
            {attempts.map(renderPoint)}
          </div>;
        })}
      </div>
      <SubmissionDetail event={current} />
    </div>
  </section>;
}
