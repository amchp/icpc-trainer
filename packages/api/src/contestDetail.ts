import { schema } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES, judgeFromProvider, SUBMISSION_STATUSES } from "@icpc-trainer/shared";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import type { ApiContext } from "./index.js";
import { cacheComparisons } from "./upsolvingComparisons.js";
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
  judgeId?: string;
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
  // Keep the virtual field in bySolved for Upsolving and older clients.
  qojOriginal?: ContestRun["bySolved"];
  bySolved: Array<{
    total: number;
    peers: number;
    // Per-problem distributions are independent, with no roster or team identifiers.
    stats: Record<string, { solves: number; times: number[] }>;
  }>;
}

export type ContestTimeline =
  | { state: "ready"; duration: number; runs: ContestRun[] }
  | { state: "unsupported" | "unfinished" | "unmatched" | "practice" | "unofficial" | "unavailable" | "totals" };

export type TimelineLoader = (input: {
  appUserId: number;
  contestId: string;
  profiles: string[];
  submissions: TimelineSubmission[];
  friendSubmissions?: TimelineSubmission[];
  durationSeconds?: number | null;
  qojTasks?: { id: string; name: string; link: string }[];
}) => Promise<ContestTimeline>;

type DetailContext = Pick<ApiContext, "database"> & {
  judges: Pick<ApiContext["judges"], "qojTimeline" | "contestTimeline">;
};

export const getContestDetail = (ctx: ApiContext, input: z.infer<typeof contestDetailInput>) =>
  loadContestDetail(ctx, requireAppUser(ctx.appUser).id, input);

async function loadContestDetail(ctx: DetailContext, appUserId: number, input: z.infer<typeof contestDetailInput>) {
  const checkedAt = Date.now();
  const { contests, users, appUserJudgeUsers: roster, userContestStates: states, problems } = schema;
  // Only synced profiles belonging to this viewer may initiate a standings request.
  const profiles = await ctx.database.db.select({
    id: contests.id, name: contests.name, link: contests.link, durationSeconds: contests.durationSeconds,
    handle: users.username, userId: users.id, submissionCount: states.submissionCount
  }).from(contests)
    .innerJoin(states, and(eq(states.contestId, contests.id), eq(states.simulated, true)))
    .innerJoin(roster, and(eq(roster.userId, states.userId), eq(roster.appUserId, appUserId),
      eq(roster.role, USER_TYPES.Profile)))
    .innerJoin(users, and(eq(users.id, roster.userId), eq(users.judge, contests.judge)))
    .where(and(eq(contests.judge, judgeFromProvider(input.judge)), eq(contests.judgeId, input.judgeId)));
  const contest = profiles[0];
  if (!contest) throw new TRPCError({ code: "NOT_FOUND" });

  const { submissions, judgeSubmissionHistory: history, contestSubmissionModes: modes } = schema;
  const profileIds = profiles.map(p => p.userId);
  const regular = input.judge === JUDGES.Codeforces && Number(input.judgeId) < 100000;
  const visible = or(inArray(roster.userId, profileIds), regular ? eq(roster.role, USER_TYPES.Friend) : undefined);

  // The roster-first plan reads every submission for each Friend. Start with
  // the contest's short problem list, even on hosts with stale statistics.
  const mapped = () => ctx.database.db.select({
    handle: users.username, id: submissions.judgeId, problemId: problems.judgeId, role: roster.role,
    virtualStartSeconds: sql<number | null>`case when ${history.isPractice} then null
      else coalesce(${history.virtualStartSeconds}, ${modes.virtualStartSeconds}) end`,
    virtualTeamId: sql<number | null>`case when ${history.virtualStartSeconds} is not null
      then ${history.virtualTeamId} else ${modes.virtualTeamId} end`,
    excluded: sql<"PRACTICE" | "OUT_OF_COMPETITION" | null>`case
      when ${history.isPractice} then 'PRACTICE'
      when ${history.virtualStartSeconds} is null and ${modes.mode} in ('PRACTICE', 'OUT_OF_COMPETITION')
        then ${modes.mode} end`,
    submittedAt: submissions.submittedAt, verdict: submissions.status
  }).from(problems)
    .crossJoin(submissions).crossJoin(users).crossJoin(roster)
    .leftJoin(history, and(eq(history.userId, submissions.userId), eq(history.judgeId, submissions.judgeId)))
    .leftJoin(modes, eq(modes.submissionId, submissions.id))
    .where(and(eq(problems.contestId, contest.id), eq(submissions.problemId, problems.id),
      eq(users.id, submissions.userId), eq(roster.userId, users.id), eq(roster.appUserId, appUserId),
      eq(submissions.judge, judgeFromProvider(input.judge)),
      visible, or(isNull(history.isPending), eq(history.isPending, false))));

  // A feed entry can arrive before its problem is imported. For Codeforces
  // collect just those gaps, leaving mapped verdicts and timestamps authoritative.
  const feed = ctx.database.db.select({
    handle: users.username, id: history.judgeId, problemId: history.judgeProblemId, role: roster.role,
    virtualStartSeconds: history.virtualStartSeconds, virtualTeamId: history.virtualTeamId,
    excluded: sql<"PRACTICE" | null>`case when ${history.isPractice} then 'PRACTICE' end`,
    submittedAt: history.submittedAt, verdict: history.status
  }).from(roster).innerJoin(users, eq(users.id, roster.userId))
    .crossJoin(history)
    .where(and(eq(history.userId, users.id), eq(roster.appUserId, appUserId), visible,
      eq(users.judge, judgeFromProvider(input.judge)),
      eq(history.judgeContestId, input.judgeId), eq(history.isPending, false),
      input.judge === JUDGES.Codeforces ? sql`not exists (select 1 from ${submissions}
        where ${submissions.judgeId} = ${history.judgeId} and ${submissions.judge} = ${JUDGES.Codeforces}
        and ${submissions.userId} = ${history.userId})` : undefined));
  const loadCatalog = () => ctx.database.db
    .select({ judgeId: problems.judgeId, name: problems.name, link: problems.link, solves: problems.solves })
    .from(problems).where(eq(problems.contestId, contest.id)).orderBy(problems.name);
  const context = { appUserId, contestId: input.judgeId, profiles: profiles.map(p => p.handle) };
  let timeline: ContestTimeline;
  let attempts: TimelineSubmission[];
  let catalogRows: Awaited<ReturnType<typeof loadCatalog>> | undefined;
  if (input.judge === JUDGES.Qoj) {
    // Snapshot IDs are synthetic. Only the judge's timestamped feed can supply markers.
    const [tasks, logs] = await ctx.database.db.batch([loadCatalog(), feed]);
    catalogRows = tasks;
    timeline = await ctx.judges.qojTimeline?.({
      ...context, durationSeconds: contest.durationSeconds,
      submissions: logs.map(({ handle, id, problemId, submittedAt, verdict }) => ({ handle, id, problemId, submittedAt, verdict })),
      qojTasks: tasks.map(p => ({ id: p.judgeId, name: p.name, link: p.link }))
    }) ?? { state: "totals" };
    attempts = timeline.state === "ready" ? [] : await mapped();
  } else {
    const [saved, gaps] = await ctx.database.db.batch([mapped(), feed]);
    const rows = [...saved, ...gaps];
    const own = rows.filter(s => s.role === USER_TYPES.Profile);
    attempts = own;
    const timed = (role: USER_TYPES) => rows.filter(s => s.role === role && !s.excluded)
      .map(({ role, excluded, ...attempt }) => attempt);
    const allExcluded = regular && own.every(s => s.excluded) && profiles.every(profile =>
      own.filter(s => s.handle === profile.handle).length >= Math.max(1, profile.submissionCount));
    timeline = allExcluded ? { state: own.some(s => s.excluded === "OUT_OF_COMPETITION") ? "unofficial" : "practice" }
      : await ctx.judges.contestTimeline?.({
        ...context, submissions: timed(USER_TYPES.Profile),
        friendSubmissions: regular ? timed(USER_TYPES.Friend) : undefined
      }) ?? { state: "unavailable" };
  }
  if (!regular) {
    await cacheComparisons(ctx.database, appUserId, contest.id, profileIds, timeline, checkedAt);
  }
  if (timeline.state === "ready") return { name: contest.name, link: contest.link, timeline, catalog: [] };

  // QOJ profile snapshots and later practice both describe progress, not a timed run.
  const progress = new Map<string, "accepted" | "tried">();
  for (const { problemId, verdict } of attempts) {
    if (verdict === SUBMISSION_STATUSES.AC) progress.set(problemId, "accepted");
    else if (!progress.has(problemId)) progress.set(problemId, "tried");
  }
  const rows = catalogRows ?? await loadCatalog();
  const catalog = rows.map(({ judgeId, ...row }) => ({ ...row, progress: progress.get(judgeId) ?? null }));

  return { name: contest.name, link: contest.link, timeline, catalog };
}

// Backfill a bounded number of contests per sync. Never fan out to judges from a Problems request.
export async function refreshUpsolvingComparisons(ctx: DetailContext, appUserId: number,
  judge: z.infer<typeof judgeProviderSchema>) {
  const { contests, userContestStates: states, appUserJudgeUsers: roster, upsolvingComparisons: cache } = schema;
  const stale = Date.now() - 24 * 60 * 60 * 1000;
  const candidates = await ctx.database.db.select({ judgeId: contests.judgeId }).from(roster)
    .innerJoin(states, and(eq(states.userId, roster.userId), eq(states.simulated, true)))
    .innerJoin(contests, eq(contests.id, states.contestId))
    .leftJoin(cache, and(eq(cache.appUserId, roster.appUserId), eq(cache.contestId, contests.id)))
    .where(and(eq(roster.appUserId, appUserId), eq(roster.role, USER_TYPES.Profile),
      eq(contests.judge, judgeFromProvider(judge)), lt(states.acceptedCount, states.submissionCount),
      judge === JUDGES.Codeforces ? sql`cast(${contests.judgeId} as integer) >= 100000` : undefined,
      or(isNull(cache.checkedAt), lt(cache.checkedAt, stale), lt(cache.checkedAt, states.updatedAt))))
    .groupBy(contests.id)
    .orderBy(desc(sql`max(${cache.checkedAt} is null or ${cache.checkedAt} < ${states.updatedAt})`),
      desc(sql`max(${states.lastSubmissionAt})`), asc(cache.checkedAt), desc(contests.id))
    .limit(2);
  for (const { judgeId } of candidates) {
    const input = contestDetailInput.safeParse({ judge, judgeId });
    if (input.success) await loadContestDetail(ctx, appUserId, input.data);
  }
}
