import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES, type UpsolvingProblemStatus } from "@icpc-trainer/shared";
import { and, asc, countDistinct, eq, notExists } from "drizzle-orm";

const { appUserJudgeUsers, appUserProblemReviews, contests, problems, problemTags, submissions } = schema;

export interface FindProblemRow {
  readonly status?: UpsolvingProblemStatus;
  readonly contestName: string;
  readonly contestLink: string;
  readonly problemJudgeId: string;
  readonly problemName: string;
  readonly problemLink: string;
  readonly rating: number;
  readonly solvePercentage: number;
  readonly friendSolvedCount: number;
  readonly tags: readonly string[];
}

export interface FindProblemsOverview {
  readonly rows: readonly FindProblemRow[];
  readonly tags: readonly {
    readonly name: string;
    readonly count: number;
  }[];
  readonly ratingRange: {
    readonly min: number | null;
    readonly max: number | null;
  };
}

export const getFindProblemsOverview = async (
  database: DatabaseService,
  appUserId: number,
  limit?: number
): Promise<FindProblemsOverview> => {
  const eligibility = and(
    eq(problems.judge, JUDGES.Codeforces),
    notExists(
      database.db
        .select({ id: submissions.id })
        .from(submissions)
        .innerJoin(appUserJudgeUsers, eq(appUserJudgeUsers.userId, submissions.userId))
        .where(and(
          eq(submissions.problemId, problems.id),
          eq(appUserJudgeUsers.appUserId, appUserId),
          eq(appUserJudgeUsers.role, USER_TYPES.Profile),
          eq(submissions.status, SUBMISSION_STATUSES.AC)
        ))
    )
  );
  const problemRowsPromise = database.db
    .select({
      problemId: problems.id,
      contestName: contests.name,
      contestLink: contests.link,
      problemJudgeId: problems.judgeId,
      problemName: problems.name,
      problemLink: problems.link,
      rating: problems.rating,
      solvePercentage: problems.solvePercentage,
      tag: problemTags.tag,
      manualStatus: appUserProblemReviews.status
    })
    .from(problems)
    .innerJoin(contests, eq(contests.id, problems.contestId))
    .leftJoin(problemTags, eq(problemTags.problemId, problems.id))
    .leftJoin(appUserProblemReviews, and(
      eq(appUserProblemReviews.problemId, problems.id),
      eq(appUserProblemReviews.appUserId, appUserId)
    ))
    .where(eligibility)
    .orderBy(asc(problems.rating), asc(contests.name), asc(problems.judgeId), asc(problemTags.tag))
    .limit(limit ?? -1)
    .all();

  const friendSolvedRowsPromise = database.db
    .select({
      problemId: submissions.problemId,
      friendSolvedCount: countDistinct(submissions.userId)
    })
    .from(submissions)
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, submissions.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Friend)
    ))
    .where(and(
      eq(submissions.judge, JUDGES.Codeforces),
      eq(submissions.status, SUBMISSION_STATUSES.AC)
    ))
    .groupBy(submissions.problemId)
    .all();
  const profileSubmissionRowsPromise = database.db
    .select({ problemId: submissions.problemId })
    .from(submissions)
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, submissions.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .where(eq(submissions.judge, JUDGES.Codeforces))
    .groupBy(submissions.problemId)
    .all();
  const [problemRows, friendSolvedRows, profileSubmissionRows] = await Promise.all([
    problemRowsPromise, friendSolvedRowsPromise, profileSubmissionRowsPromise
  ]);
  const attemptedProblemIds = new Set(profileSubmissionRows.map((row) => row.problemId));
  const friendSolvedCountByProblemId = new Map(
    friendSolvedRows.map((row) => [row.problemId, row.friendSolvedCount])
  );

  const rowsByProblemId = new Map<number, FindProblemRow & { tags: string[] }>();
  const problemIdsByTag = new Map<string, Set<number>>();

  for (const row of problemRows) {
    const existing = rowsByProblemId.get(row.problemId);
    if (existing === undefined) {
      rowsByProblemId.set(row.problemId, {
        status: row.manualStatus ?? (attemptedProblemIds.has(row.problemId) ? "attempted" : "new"),
        contestName: row.contestName,
        contestLink: row.contestLink,
        problemJudgeId: row.problemJudgeId,
        problemName: row.problemName.trim() || row.problemJudgeId,
        problemLink: row.problemLink,
        rating: row.rating,
        solvePercentage: row.solvePercentage,
        friendSolvedCount: friendSolvedCountByProblemId.get(row.problemId) ?? 0,
        tags: []
      });
    }

    if (row.tag !== null) {
      const problemRow = rowsByProblemId.get(row.problemId);
      if (problemRow !== undefined && !problemRow.tags.includes(row.tag)) {
        problemRow.tags.push(row.tag);
      }

      const problemIds = problemIdsByTag.get(row.tag) ?? new Set<number>();
      problemIds.add(row.problemId);
      problemIdsByTag.set(row.tag, problemIds);
    }
  }

  const visibleRatings = [...rowsByProblemId.values()].map((row) => row.rating);

  return {
    rows: [...rowsByProblemId.values()].map((row) => ({
      ...row,
      tags: [...row.tags].sort((a, b) => a.localeCompare(b))
    })),
    tags: [...problemIdsByTag.entries()]
      .map(([name, problemIds]) => ({
        name,
        count: problemIds.size
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ratingRange: {
      min: visibleRatings.length === 0 ? null : Math.min(...visibleRatings),
      max: visibleRatings.length === 0 ? null : Math.max(...visibleRatings)
    }
  };
};
