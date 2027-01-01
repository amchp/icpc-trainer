import { schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import type { initTRPC } from "@trpc/server";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import type { ApiContext } from "./index.js";
import { accessibleProblem, rosterIds } from "./problemMetadata.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T ? T : never;
const { appUserJudgeUsers: roster, judgeSubmissionHistory: history, appUserProblemReviews: reviews,
  users, submissions, problems, contests } = schema;
const membership = (owner: number) => and(eq(roster.appUserId, owner),
  inArray(roster.role, [USER_TYPES.Profile, USER_TYPES.Friend]));

// QOJ profile snapshots have synthetic submission dates. Only use real timed
// history there. For Codeforces, include older imports that predate the feed.
const missingFromFeed = sql`not exists (select 1 from ${history}
  where ${history.userId} = ${submissions.userId} and ${history.judgeId} = ${submissions.judgeId})`;

async function members({ db }: DatabaseService, owner: number) {
  return db.select({
    id: users.id, handle: users.username, judge: users.judge, role: roster.role,
    latest: sql<number>`max(
      coalesce((select max(${history.submittedAt}) from ${history}
        where ${history.userId} = ${users.id} and ${history.isPending} = 0), 0),
      coalesce((select max(${submissions.submittedAt}) from ${submissions}
        where ${submissions.userId} = ${users.id} and ${submissions.judge} = ${JUDGES.Codeforces}
        and ${missingFromFeed}), 0))`.mapWith(Number)
  }).from(roster).innerJoin(users, eq(users.id, roster.userId))
    .where(membership(owner)).orderBy(users.username, users.judge);
}

const timestamp = z.number().int().nonnegative().max(Date.UTC(2100, 0));
const range = z.object({
  start: timestamp, end: timestamp, members: z.array(z.number().int().positive()).min(1).max(100)
}).refine(input => input.end > input.start && input.end - input.start <= 15 * 86400000);

async function activity(database: DatabaseService, owner: number, input: z.infer<typeof range>) {
  const { db } = database;
  const selected = db.select({ id: roster.userId }).from(roster)
    .where(and(membership(owner), inArray(roster.userId, input.members)));
  const start = new Date(input.start), end = new Date(input.end);
  const profiles = rosterIds(database, owner, USER_TYPES.Profile);
  const fields = {
    member: users.id, handle: users.username, judge: users.judge, link: problems.link, catalogId: problems.id,
    manual: reviews.status,
    editable: sql`(${problems.id} is not null and ${accessibleProblem(database, owner)})`.mapWith(Boolean),
    solved: sql`exists (select 1 from ${submissions} as accepted
      where accepted.problem_id = ${problems.id} and accepted.status = ${SUBMISSION_STATUSES.AC}
      and accepted.user_id in ${profiles})`.mapWith(Boolean)
  };
  const ownReview = and(eq(reviews.appUserId, owner), eq(reviews.problemId, problems.id));
  const [feed, older] = await Promise.all([
    db.select({
      ...fields, id: history.judgeId, problem: history.problemName, problemId: history.judgeProblemId,
      contestId: history.judgeContestId, status: history.status, time: history.submittedAt
    }).from(history).innerJoin(users, eq(history.userId, users.id))
      .leftJoin(problems, and(eq(problems.judge, users.judge), eq(problems.judgeId, history.judgeProblemId), isNull(problems.appUserId)))
      .leftJoin(reviews, ownReview)
      .where(and(inArray(history.userId, selected), eq(history.isPending, false),
        gte(history.submittedAt, start), lt(history.submittedAt, end))),
    db.select({
      ...fields, id: submissions.judgeId, problem: problems.name, problemId: problems.judgeId,
      contestId: contests.judgeId, status: submissions.status, time: submissions.submittedAt
    }).from(submissions).innerJoin(users, eq(users.id, submissions.userId))
      .innerJoin(problems, eq(problems.id, submissions.problemId)).innerJoin(contests, eq(contests.id, problems.contestId))
      .leftJoin(reviews, ownReview)
      .where(and(inArray(submissions.userId, selected), eq(submissions.judge, JUDGES.Codeforces), isNull(problems.appUserId), missingFromFeed,
        gte(submissions.submittedAt, start), lt(submissions.submittedAt, end)))
  ]);
  return [...feed, ...older].map(row => ({ ...row, time: row.time.getTime() })).sort((a, b) => a.time - b.time);
}

export type RecapMember = Awaited<ReturnType<typeof members>>[number];
export type RecapSubmission = Awaited<ReturnType<typeof activity>>[number];

export const createRecapRouter = (t: TrpcInstance) => t.router({
  roster: t.procedure.query(async ({ ctx }) => {
    const owner = requireAppUser(ctx.appUser).id;
    return { owner, members: await members(ctx.database, owner) };
  }),
  activity: t.procedure.input(range).query(({ ctx, input }) => activity(ctx.database, requireAppUser(ctx.appUser).id, input))
});
