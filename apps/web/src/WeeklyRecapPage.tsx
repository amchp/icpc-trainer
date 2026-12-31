import "./i18n/registerRecapResources.js";
import type { RecapMember } from "@icpc-trainer/api";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button } from "./components/ui.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { RecapTimeline } from "./RecapTimeline.js";
import { readTeam, RecapTeam } from "./RecapTeam.js";
import { dateInput, dayStart, weekStart } from "./recapModel.js";
import { trpc } from "./trpc.js";

function Retry({ retry }: { retry: () => void }) {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  return <div role="alert" className="mt-6 space-x-3 text-sm">{t("retry")} <Button variant="secondary" onClick={retry}>{common("retry")}</Button></div>;
}

function TeamWeek({ owner, members }: { owner: number; members: RecapMember[] }) {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  const { locale } = useLocale();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [saved, setSaved] = useState(() => readTeam(owner));
  const [chosen, setChosen] = useState<number | null>(null);
  const profiles = members.filter(m => m.role === "profile");
  const picked = members.filter(m => saved.includes(m.id));
  const team = picked.length ? picked : profiles.length ? profiles.slice(0, 100) : members.slice(0, 1);
  const latest = weekStart(Math.min(now, Math.max(...team.map(m => m.latest)) || now));
  const week = chosen ?? latest;
  const thisWeek = weekStart(now);
  const input = { members: team.map(m => m.id), start: week, end: dayStart(week, 7) };
  const query = useQuery({
    queryKey: [...queryKeys.recapActivity, input],
    queryFn: ({ signal }) => trpc.recap.activity.query(input, { signal }),
    staleTime: trainingStaleTime
  });
  const dateLabel = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" })
    .formatRange(week, dayStart(week, 6));
  const names = team.map(m => m.handle).join(", ");
  return <>
    <div className="mb-6 flex items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{t("title")}</h1>
        <p className="mt-1 truncate text-sm text-zinc-400" title={names}>{names}</p>
      </div>
      <RecapTeam owner={owner} members={members} selected={input.members} onSave={setSaved} />
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-4">
      <div className="flex items-center gap-1">
        <Button variant="ghost" className="size-8 px-0" aria-label={t("previous")} disabled={week <= new Date(2000, 0, 3).getTime()}
          onClick={() => setChosen(dayStart(week, -7))}><ChevronLeft size={17} /></Button>
        <label className="relative flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm font-medium hover:text-blue-300 focus-within:ring-2 focus-within:ring-blue-400 sm:text-base">
          <CalendarDays size={16} className="text-zinc-400" /><span aria-live="polite">{dateLabel}</span>
          <input type="date" aria-label={t("jump")} className="absolute inset-0 size-full cursor-pointer opacity-0"
            min="2000-01-03" max={dateInput(now)} value={dateInput(week)}
            onClick={e => { try { e.currentTarget.showPicker?.(); } catch { /* Native input remains usable in embedded browsers. */ } }}
            onChange={e => {
              if (e.target.value && e.target.validity.valid) setChosen(weekStart(new Date(e.target.value + "T12:00").getTime()));
            }} />
        </label>
        <Button variant="ghost" className="size-8 px-0" aria-label={t("next")} disabled={week >= thisWeek}
          onClick={() => setChosen(dayStart(week, 7))}><ChevronRight size={17} /></Button>
      </div>
      {week !== thisWeek && <Button variant="secondary" className="h-8 text-xs" onClick={() => setChosen(thisWeek)}>{t("thisWeek")}</Button>}
      {latest !== week && latest !== thisWeek && <Button variant="ghost" className="h-8 text-xs text-blue-300" onClick={() => setChosen(null)}>{t("latest")}</Button>}
    </div>
    {query.isPending ? <p className="mt-6" role="status">{common("loading")}</p> : query.isError ?
      <Retry retry={() => void query.refetch()} /> :
      <RecapTimeline key={week + "/" + input.members.join(",")} week={week} rows={query.data.filter(row => row.time <= now)} />}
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
  return <main className="ph-no-capture ph-mask mx-auto w-full max-w-6xl px-3 py-8 sm:px-8">
    {roster.isPending ? <p role="status">{common("loading")}</p> : roster.isError ?
      <Retry retry={() => void roster.refetch()} /> : roster.data.members.length ?
        <TeamWeek key={roster.data.owner} {...roster.data} /> :
        <section>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-4 text-zinc-400">{t("noTeam")}</p>
          <div className="mt-3 flex gap-4 text-blue-300">
            <a className="hover:underline" href={appPaths.profiles}>{t("connect")}</a>
            <a className="hover:underline" href={appPaths.friends}>{t("manage")}</a>
          </div>
        </section>}
  </main>;
}
