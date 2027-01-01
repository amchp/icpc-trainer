import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, History, Gavel, ListRestart, Search, Trophy, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button, Skeleton } from "./components/ui.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { useLeetcodeStatus } from "./useLeetcode.js";
import { useProblemIntent } from "./useProblemIntent.js";
import { cn } from "./lib.js";

const learn = { id: "learn", to: appPaths.resources, search: {}, icon: BookOpen } as const;
const connectJudge = { id: "connectJudge", to: appPaths.connectJudges, search: {}, icon: Gavel } as const;
const activities = [
  { id: "findProblems", to: appPaths.findProblems, search: {}, icon: Search },
  { id: "upsolving", to: appPaths.findProblems, search: { participation: "participated" }, icon: ListRestart },
  { id: "recentlySolved", to: appPaths.recap, search: {}, icon: History },
  { id: "findContest", to: appPaths.contests, search: { participation: "not-participated" }, icon: Trophy },
  learn,
  { id: "addProfiles", to: appPaths.profiles, search: {}, icon: UserPlus },
  { id: "addFriends", to: appPaths.friends, search: {}, icon: Users },
  connectJudge
] as const;

export function HomePage(): React.JSX.Element {
  const { t } = useTranslation("shell");
  const { t: commonT } = useTranslation("common");
  const { hasConnectedJudge, status, refresh } = useConnectedJudges();
  const [retrying, setRetrying] = useState(false);
  const problemIntent = useProblemIntent();
  const leetcode = useLeetcodeStatus();
  const hasLeetcode = !!leetcode.data && !leetcode.data.expired;
  const visibleActivities = hasConnectedJudge
    ? activities
    : hasLeetcode ? [activities[0], { ...activities[2], to: appPaths.findProblems, search: { status: "solved" } }, learn, connectJudge] : [connectJudge, learn];

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <section className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">{t("home.title")}</h1>
        {status === "ready" && !hasConnectedJudge && !hasLeetcode ? (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-400">
            {t("home.noJudgeSubtitle")}
          </p>
        ) : null}
      </section>

      {status === "error" ? (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
          <p role="alert" className="flex-1 text-sm text-zinc-400">{t("home.connectionError")}</p>
          <Button variant="secondary" disabled={retrying} onClick={() => {
            setRetrying(true);
            // The connection error stays visible if refreshing fails.
            void refresh().catch(() => undefined).finally(() => setRetrying(false));
          }}>
            {commonT("retry")}
          </Button>
        </div>
      ) : null}

      {status === "loading" ? (
        <div role="status" aria-label={t("home.loading")} className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <nav aria-label={t("home.activitiesLabel")} className={cn("grid gap-4 sm:grid-cols-2", hasConnectedJudge && "lg:grid-cols-3")}>
          {visibleActivities.map(({ id, to, search, icon: Icon }) => (
            <Link
              key={id}
              to={to}
              search={search}
              {...(to === appPaths.findProblems ? problemIntent : {})}
              aria-labelledby={`home-${id}-title`}
              aria-describedby={`home-${id}-description`}
              className="group flex min-h-48 flex-col rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 transition-colors hover:border-blue-400/60 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 motion-reduce:transition-none"
            >
              <div className="mb-6 flex items-center justify-between">
                <Icon className="size-6 text-blue-300" aria-hidden="true" />
                <ArrowRight className="size-4 text-zinc-600 transition-colors group-hover:text-blue-300 motion-reduce:transition-none" aria-hidden="true" />
              </div>
              <h2 id={`home-${id}-title`} className="text-base font-semibold text-zinc-100">{t(`home.activities.${id}.title`)}</h2>
              <p id={`home-${id}-description`} className="mt-2 text-sm leading-6 text-zinc-400">{t(`home.activities.${id}.description`)}</p>
            </Link>
          ))}
        </nav>
      )}
    </main>
  );
}
