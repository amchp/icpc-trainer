import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { and, countDistinct, eq, inArray, or, sql } from "drizzle-orm";

const { appUserJudgeUsers, problems, problemTags, submissions } = schema;

export const rosterIds = (database: DatabaseService, appUserId: number, role: USER_TYPES) =>
  database.db.select({ id: appUserJudgeUsers.userId })
    .from(appUserJudgeUsers)
    .where(and(eq(appUserJudgeUsers.appUserId, appUserId), eq(appUserJudgeUsers.role, role)));

// Codeforces is shared. Other problems require a simulated contest on a profile.
export const accessibleProblem = (database: DatabaseService, owner: number) => {
  const { userContestStates } = schema;
  return or(
    eq(problems.judge, JUDGES.Codeforces),
    inArray(problems.contestId, database.db.select({ id: userContestStates.contestId })
      .from(userContestStates).where(and(
        eq(userContestStates.simulated, true),
        inArray(userContestStates.userId, rosterIds(database, owner, USER_TYPES.Profile))
      )))
  );
};

// Scalar subqueries keep one result per problem even when a preview ends on a multi-tag problem.
export const problemMetadata = (database: DatabaseService, appUserId: number, judge?: JUDGES) => {
  // Hosted Turso rejects ORDER BY inside json_group_array. Sort the decoded values instead.
  const tags = database.db
    .select({ tags: sql`json_group_array(${problemTags.tag})` })
    .from(problemTags)
    .where(eq(problemTags.problemId, problems.id));
  const friendCount = database.db
    .select({ count: countDistinct(submissions.userId) })
    .from(submissions)
    .where(and(
      eq(submissions.problemId, problems.id),
      eq(submissions.status, SUBMISSION_STATUSES.AC),
      judge === undefined ? undefined : eq(submissions.judge, judge),
      inArray(submissions.userId, rosterIds(database, appUserId, USER_TYPES.Friend))
    ));
  return {
    tags: sql`${tags}`.mapWith((value): string[] => JSON.parse(value)),
    friendSolvedCount: sql`${friendCount}`.mapWith(Number)
  };
};
