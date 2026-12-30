import { schema } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES, judgeFromProvider, SUBMISSION_STATUSES } from "@icpc-trainer/shared";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import type { ApiContext } from "./index.js";
import { judgeProviderSchema } from "./judgeProvider.js";

export const contestDetailInput = z.object({
  judge: judgeProviderSchema,
  judgeId: z.string().regex(/^\d{1,12}$/)
});

export interface PeerStats {
  known: number;
  solves: number;
  timed: number;
  median: number | null;
  q1: number | null;
  q3: number | null;
}

export interface TimelineSubmission {
  virtualStartSeconds?: number | null;
  virtualTeamId?: number | null;
  handle: string;
  id: string;
  problemId: string;
  submittedAt: Date;
  verdict: `${SUBMISSION_STATUSES}`;
}

export interface TimelineProblem extends PeerStats {
  link?: string;
  attempts?: Array<{ elapsed: number; verdict: TimelineSubmission["verdict"] }>;
  index: string;
  name: string;
  solved: boolean | null;
  elapsed: number | null;
}

export interface ContestRun {
  comparison?: "friends" | "qoj";
  profile: string;
  size: number;
  virtual: boolean;
  peers: number;
  problems: TimelineProblem[];
  bySolved: Array<{
    total: number;
    peers: number;
    // Per-problem distributions are independent, with no roster or team identifiers.
    stats: Record<string, { solves: number; times: number[] }>;
  }>;
}

export type ContestTimeline =
  | { state: "ready"; duration: number; runs: ContestRun[] }
  | { state: "unsupported" | "unfinished" | "unmatched" | "practice" | "unavailable" | "totals" };

export type TimelineLoader = (input: {
  appUserId: number;
  contestId: string;
  profiles: string[];
  submissions: TimelineSubmission[];
  friendSubmissions?: TimelineSubmission[];
  qojTasks?: { id: string; name: string; link: string }[];
}) => Promise<ContestTimeline>;

export const getContestDetail = async (ctx: ApiContext, input: z.infer<typeof contestDetailInput>) => {
  const appUserId = requireAppUser(ctx.appUser).id;
  const { contests, users, appUserJudgeUsers: roster, userContestStates: states, problems } = schema;
  // Only synced profiles belonging to this viewer may initiate a standings request.
  const profiles = await ctx.database.db.select({
    id: contests.id, name: contests.name, link: contests.link, handle: users.username, userId: users.id
  }).from(contests)
    .innerJoin(states, and(eq(states.contestId, contests.id), eq(states.simulated, true)))
    .innerJoin(roster, and(eq(roster.userId, states.userId), eq(roster.appUserId, appUserId),
      eq(roster.role, USER_TYPES.Profile)))
    .innerJoin(users, and(eq(users.id, roster.userId), eq(users.judge, contests.judge)))
    .where(and(eq(contests.judge, judgeFromProvider(input.judge)), eq(contests.judgeId, input.judgeId)));
  const contest = profiles[0];
  if (!contest) throw new TRPCError({ code: "NOT_FOUND" });

  const { submissions, judgeSubmissionHistory: history } = schema;
  const profileIds = profiles.map(p => p.userId);
  const profileHandles = profiles.map(p => p.handle);
  const regular = input.judge === JUDGES.Codeforces && Number(input.judgeId) < 100000;
  const rowsWithRole = await ctx.database.db.select({
    handle: users.username, id: submissions.judgeId, problemId: problems.judgeId, role: roster.role,
    virtualStartSeconds: history.virtualStartSeconds, virtualTeamId: history.virtualTeamId,
    submittedAt: submissions.submittedAt, verdict: submissions.status
  }).from(submissions)
    .innerJoin(users, eq(users.id, submissions.userId))
    .innerJoin(roster, and(eq(roster.userId, users.id), eq(roster.appUserId, appUserId)))
    .innerJoin(problems, eq(problems.id, submissions.problemId))
    .leftJoin(history, and(eq(history.userId, submissions.userId), eq(history.judgeId, submissions.judgeId)))
    .where(and(eq(problems.contestId, contest.id), eq(submissions.judge, judgeFromProvider(input.judge)),
      or(inArray(submissions.userId, profileIds), regular ? eq(roster.role, USER_TYPES.Friend) : undefined),
      or(isNull(history.isPending), eq(history.isPending, false))));
  const attempts = rowsWithRole.filter(s => s.role === USER_TYPES.Profile).map(({role, ...s}) => s);
  const loadCatalog = () => ctx.database.db
    .select({ judgeId: problems.judgeId, name: problems.name, link: problems.link, solves: problems.solves })
    .from(problems).where(eq(problems.contestId, contest.id)).orderBy(problems.name);
  const context = { appUserId, contestId: input.judgeId, profiles: profileHandles };
  const qojCatalog = input.judge === JUDGES.Qoj ? await loadCatalog() : undefined;
  let timeline: ContestTimeline;
  if (qojCatalog) {
    // Snapshot IDs are synthetic. Only the judge's timestamped feed can supply markers.
    const logs = await ctx.database.db.select({
      handle: users.username, id: history.judgeId, problemId: history.judgeProblemId,
      submittedAt: history.submittedAt, verdict: history.status
    }).from(history).innerJoin(users, eq(users.id, history.userId))
      .where(and(inArray(history.userId, profileIds), eq(history.judgeContestId, input.judgeId), eq(history.isPending, false)));
    timeline = await ctx.judges.qojTimeline?.({
      ...context, submissions: logs, qojTasks: qojCatalog.map(p => ({ id: p.judgeId, name: p.name, link: p.link }))
    }) ?? { state: "totals" };
  } else {
    timeline = await ctx.judges.contestTimeline?.({
      ...context, submissions: attempts,
      friendSubmissions: regular ? rowsWithRole.filter(s => s.role === USER_TYPES.Friend).map(({role, ...s}) => s) : undefined
    }) ?? { state: "unavailable" };
  }
  if (timeline.state === "ready") return { name: contest.name, link: contest.link, timeline, catalog: [] };

  // QOJ profile snapshots and later practice both describe progress, not a timed run.
  const progress = new Map<string, "accepted" | "tried">();
  for (const { problemId, verdict } of attempts) {
    if (verdict === SUBMISSION_STATUSES.AC) progress.set(problemId, "accepted");
    else if (!progress.has(problemId)) progress.set(problemId, "tried");
  }
  const rows = qojCatalog ?? await loadCatalog();
  const catalog = rows.map(({ judgeId, ...row }) => ({ ...row, progress: progress.get(judgeId) ?? null }));

  return { name: contest.name, link: contest.link, timeline, catalog };
};
