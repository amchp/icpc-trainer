import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES, type UpsolvingProblemStatus } from "@icpc-trainer/shared";
import { and, isNull, asc, eq, exists, inArray, notExists, sql } from "drizzle-orm";

import { problemMetadata, rosterIds } from "./problemMetadata.js";

const { appUserProblemReviews, contests, problems, submissions } = schema;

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
  const profileSubmission = and(
    eq(submissions.problemId, problems.id),
    inArray(submissions.userId, rosterIds(database, appUserId, USER_TYPES.Profile))
  );
  const accepted = database.db.select({ id: submissions.id }).from(submissions)
    .where(and(profileSubmission, eq(submissions.status, SUBMISSION_STATUSES.AC)));
  const attempted = database.db.select({ id: submissions.id }).from(submissions)
    .where(and(profileSubmission, eq(submissions.judge, JUDGES.Codeforces)));
  const eligible = and(isNull(problems.appUserId), eq(problems.judge, JUDGES.Codeforces), notExists(accepted));
  const order = [asc(problems.rating), asc(contests.name), asc(problems.judgeId)];
  // A rating tie can span hundreds of problems. Select the preview before collecting tags and friend counts.
  const selection = limit === undefined ? eligible : inArray(problems.id, database.db
    .select({ id: problems.id })
    .from(problems)
    .innerJoin(contests, eq(contests.id, problems.contestId))
    .where(eligible)
    .orderBy(...order)
    .limit(limit));
  const problemRows = await database.db
    .select({
      contestName: contests.name,
      contestLink: contests.link,
      problemJudgeId: problems.judgeId,
      problemName: problems.name,
      problemLink: problems.link,
      rating: problems.rating,
      solvePercentage: problems.solvePercentage,
      ...problemMetadata(database, appUserId, JUDGES.Codeforces),
      attempted: sql`${exists(attempted)}`.mapWith(Boolean),
      manualStatus: appUserProblemReviews.status
    })
    .from(problems)
    .innerJoin(contests, eq(contests.id, problems.contestId))
    .leftJoin(appUserProblemReviews, and(
      eq(appUserProblemReviews.problemId, problems.id),
      eq(appUserProblemReviews.appUserId, appUserId)
    ))
    .where(selection)
    .orderBy(...order)
    .all();

  const tagCounts = new Map<string, number>();
  const rows = problemRows.map<FindProblemRow>(({ manualStatus, attempted, ...row }) => {
    for (const tag of row.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    return {
      ...row,
      status: manualStatus ?? (attempted ? "attempted" : "new"),
      problemName: row.problemName.trim() || row.problemJudgeId,
      tags: row.tags.sort((a, b) => a.localeCompare(b))
    };
  });

  return {
    rows,
    tags: [...tagCounts].map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ratingRange: {
      min: rows[0]?.rating ?? null,
      max: rows.at(-1)?.rating ?? null
    }
  };
};
