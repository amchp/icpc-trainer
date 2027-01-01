import { useUsage } from "./usage.js";
import "./i18n/registerRecapResources.js";
import type { RecapMember } from "@icpc-trainer/api";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button } from "./components/ui.js";
import { firstWeek, RecapWeekPicker } from "./RecapWeekPicker.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { JournalProvider, RecapJournal } from "./RecapJournal.js";
import { RecapTimeline, type WeekEdge } from "./RecapTimeline.js";
import { readTeam, RecapTeam } from "./RecapTeam.js";
import { dayStart, timelineEvents, weekStart } from "./recapModel.js";
import { trpc } from "./trpc.js";

function Retry({ retry }: { retry: () => void }) {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  return <div role="alert" className="mt-6 space-x-3 text-sm">{t("retry")} <Button variant="secondary" onClick={retry}>{common("retry")}</Button></div>;
}

function WeekFeed({ start, latest, members, now, onWeek }: {
  start: number; latest: number; members: number[]; now: number; onWeek: (week: number) => void;
}) {
  const { t } = useTranslation("common");
  const [weeks, setWeeks] = useState([start]);
  // Each page shares the same cache entry as a direct calendar jump.
  const queries = useQueries({
    queries: weeks.map(week => {
      const input = { members, start: week, end: dayStart(week, 7) };
      return {
        queryKey: [...queryKeys.recapActivity, input],
        queryFn: ({ signal }: { signal: AbortSignal }) => trpc.recap.activity.query(input, { signal }),
        select: timelineEvents,
        staleTime: trainingStaleTime
      };
    })
  });
  const initial = queries[weeks.indexOf(start)]!;
  if (initial.isPending) return <p className="mt-6" role="status">{t("loading")}</p>;
  if (!initial.data) return <Retry retry={() => void initial.refetch()} />;

  const edge = (older: boolean): WeekEdge | undefined => {
    const i = older ? 0 : weeks.length - 1;
    const query = queries[i]!;
    const next = dayStart(weeks[i]!, older ? -7 : 7);
    if (!query.data) return {
      loading: query.isPending, error: query.isError, load: () => void query.refetch()
    };
    if (next < firstWeek || next > latest) return;
    return {
      loading: false, error: false,
      load: () => setWeeks(current => current.includes(next) ? current : older ? [next, ...current] : [...current, next])
    };
  };
  const pages = queries.flatMap(({ data }, i) => {
    if (!data) return [];
    // The API sorts by time. Keep completed weeks stable as the clock advances.
    const events = (data.at(-1)?.row.time ?? 0) > now ? data.filter(event => event.row.time <= now) : data;
    return [{ week: weeks[i]!, events }];
  });
  return <JournalProvider>
    <RecapTimeline pages={pages} older={edge(true)} newer={edge(false)} onWeek={onWeek} />
  </JournalProvider>;
}

function TeamWeek({ owner, members }: { owner: number; members: RecapMember[] }) {
  const { t } = useTranslation("recap");
  const observe = useUsage();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [saved, setSaved] = useState(() => readTeam(owner));
  const [chosen, setChosen] = useState<number | null>(null);
  const [visibleWeek, setVisibleWeek] = useState<number>();
  const [jump, setJump] = useState(0);
  const goTo = (target: number | null, manual = true) => {
    if (manual && (target ?? latest) !== week) observe({ event: "week_changed" });
    setChosen(target);
    setVisibleWeek(undefined);
    setJump(id => id + 1);
  };
  const profiles = members.filter(m => m.role === "profile");
  const picked = members.filter(m => saved.includes(m.id));
  const team = picked.length ? picked : profiles.length ? profiles.slice(0, 100) : members.slice(0, 1);
  const latest = weekStart(Math.min(now, Math.max(...team.map(m => m.latest)) || now));
  const start = chosen ?? latest;
  const week = visibleWeek ?? start;
  const thisWeek = weekStart(now);
  const ids = team.map(m => m.id);
  const names = team.map(m => m.handle).join(", ");
  return <>
    <div className="mb-3 grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{t("title")}</h1>
        <p className="truncate text-sm text-zinc-400" title={names}>{names}</p>
      </div>
      <div className="col-span-full row-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 lg:col-span-1 lg:row-start-auto">
        <div className="flex items-center gap-1">
          <Button variant="ghost" className="size-8 px-0" aria-label={t("previous")} disabled={week <= firstWeek}
            onClick={() => goTo(dayStart(week, -7))}><ChevronLeft size={17} /></Button>
          <RecapWeekPicker week={week} now={now} onChoose={goTo} />
          <Button variant="ghost" className="size-8 px-0" aria-label={t("next")} disabled={week >= thisWeek}
            onClick={() => goTo(dayStart(week, 7))}><ChevronRight size={17} /></Button>
        </div>
        {week !== thisWeek && <Button variant="secondary" className="h-8 px-2 text-xs sm:px-3" onClick={() => goTo(thisWeek)}>{t("thisWeek")}</Button>}
        {latest !== week && latest !== thisWeek && <Button variant="ghost" className="h-8 text-xs text-blue-300" onClick={() => goTo(null)}>{t("latest")}</Button>}
      </div>
      <RecapTeam owner={owner} members={members} selected={ids} onSave={next => {
        if (next.length !== ids.length || next.some(id => !ids.includes(id))) observe({ event: "team_changed" });
        setSaved(next);
        goTo(chosen, false);
      }} />
    </div>
    <WeekFeed key={jump + "/" + start + "/" + ids.join(",")} start={start} latest={latest}
      members={ids} now={now} onWeek={setVisibleWeek} />
  </>;
}

export function WeeklyRecapPage() {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  const roster = useQuery({
    queryKey: [...queryKeys.recap, "roster"],
    queryFn: ({ signal }) => trpc.recap.roster.query(undefined, { signal }),
    staleTime: trainingStaleTime
  });
  return <main className="recap-page ph-no-capture ph-mask mx-auto w-full max-w-[100rem] px-2 py-3 sm:px-5 lg:px-8 lg:py-4">
    {roster.isPending ? <p role="status">{common("loading")}</p> : roster.isError ?
      <Retry retry={() => void roster.refetch()} /> : roster.data.members.length ?
        <TeamWeek key={roster.data.owner} {...roster.data} /> :
        <section>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="my-4 text-zinc-400">{t("noTeam")}</p>
          <RecapJournal />
          <div className="mt-3 flex gap-4 text-blue-300">
            <a className="hover:underline" href={appPaths.profiles}>{t("connect")}</a>
            <a className="hover:underline" href={appPaths.friends}>{t("manage")}</a>
          </div>
        </section>}
  </main>;
}
