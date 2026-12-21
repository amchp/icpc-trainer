import { type DatabaseService, schema } from "@icpc-trainer/db";
import { type JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { and, countDistinct, eq, inArray, sql } from "drizzle-orm";

const { appUserJudgeUsers, problems, problemTags, submissions } = schema;

export const rosterIds = (database: DatabaseService, appUserId: number, role: USER_TYPES) =>
  database.db.select({ id: appUserJudgeUsers.userId })
    .from(appUserJudgeUsers)
    .where(and(eq(appUserJudgeUsers.appUserId, appUserId), eq(appUserJudgeUsers.role, role)));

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
