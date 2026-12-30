import { schema } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES, judgeFromProvider, type SUBMISSION_STATUSES } from "@icpc-trainer/shared";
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
  handle: string;
  id: string;
  problemId: string;
  submittedAt: Date;
  verdict: `${SUBMISSION_STATUSES}`;
}

export interface TimelineProblem extends PeerStats {
  attempts?: Array<{ elapsed: number; verdict: TimelineSubmission["verdict"] }>;
  index: string;
  name: string;
  solved: boolean | null;
  elapsed: number | null;
}

export interface ContestRun {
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

  let timeline: ContestTimeline = { state: "totals" };
  if (input.judge === JUDGES.Codeforces) {
    const { submissions, judgeSubmissionHistory: history } = schema;
    const attempts = await ctx.database.db.select({
      handle: users.username, id: submissions.judgeId, problemId: problems.judgeId,
      submittedAt: submissions.submittedAt, verdict: submissions.status
    }).from(submissions)
      .innerJoin(users, eq(users.id, submissions.userId))
      .innerJoin(problems, eq(problems.id, submissions.problemId))
      .leftJoin(history, and(eq(history.userId, submissions.userId), eq(history.judgeId, submissions.judgeId)))
      .where(and(eq(problems.contestId, contest.id), eq(submissions.judge, JUDGES.Codeforces),
        inArray(submissions.userId, profiles.map(p => p.userId)),
        or(isNull(history.isPending), eq(history.isPending, false))));
    timeline = await ctx.judges.contestTimeline?.({
      appUserId, contestId: input.judgeId, profiles: profiles.map(p => p.handle), submissions: attempts
    }) ?? { state: "unavailable" };
  }
  const catalog = timeline.state === "ready" ? [] : await ctx.database.db
    .select({ name: problems.name, link: problems.link, solves: problems.solves })
    .from(problems).where(eq(problems.contestId, contest.id)).orderBy(problems.name);

  return { name: contest.name, link: contest.link, timeline, catalog };
};
