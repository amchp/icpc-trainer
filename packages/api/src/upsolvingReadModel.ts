import { type DatabaseService, schema } from "@icpc-trainer/db";
import {
  SUBMISSION_STATUSES,
  UPSOLVING_PROBLEM_STATUSES,
  USER_TYPES,
  type JudgeProvider,
  type UpsolvingProblemStatus
} from "@icpc-trainer/shared";
import { and, isNull, asc, avg, count, countDistinct, desc, eq, exists, gt, inArray, lte, notExists, notInArray, sql, sum } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { practiceCutoffs } from "./practiceImports.js";
import { problemMetadata, rosterIds } from "./problemMetadata.js";

const { contests, problems, submissions } = schema;
const { appUserJudgeUsers, appUserProblemReviews, userContestStates } = schema;

export type { UpsolvingProblemStatus };

export interface UpsolvingProblemRow {
  readonly tags?: readonly string[];
  readonly contestName: string;
  readonly judge: JudgeProvider;
  readonly problemJudgeId: string;
  readonly problemName: string;
  readonly problemLink: string;
  readonly solvePercentage: number;
  readonly rating: number;
  readonly friendSolvedCount: number;
  readonly status: UpsolvingProblemStatus;
}

export interface UpsolvingContestRow {
  readonly id: number;
  readonly judge: JudgeProvider;
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly durationSeconds: number | null;
  readonly problemCount: number;
  readonly solvedCount: number;
  readonly averageSolvePercentage: number | null;
  readonly updatedAt: string;
}

export interface UpsolvingOverview {
  readonly rows: readonly UpsolvingProblemRow[];
  readonly contests: readonly UpsolvingContestRow[];
  readonly summary: {
    readonly contestCount: number;
    readonly problemCount: number;
    readonly solvedCount: number;
    readonly attemptedCount: number;
  };
}

function simulatedContests(database: DatabaseService, appUserId: number, limit?: number) {
  return database.db
    .select({
      id: contests.id,
      judge: contests.judge,
      judgeId: contests.judgeId,
      name: contests.name,
      link: contests.link,
      durationSeconds: contests.durationSeconds,
      updatedAt: contests.updatedAt,
      problemCount: count(problems.id).as("problem_count"),
      averageSolvePercentage: avg(problems.solvePercentage).mapWith((value) =>
        value === null ? null : Number(value)
      ).as("average_solve_percentage")
    })
    .from(contests)
    .leftJoin(problems, and(isNull(problems.appUserId), eq(problems.contestId, contests.id)))
    .innerJoin(userContestStates, eq(userContestStates.contestId, contests.id))
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, userContestStates.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .where(eq(userContestStates.simulated, true))
    .groupBy(contests.id)
    .orderBy(desc(contests.updatedAt), asc(contests.name), asc(contests.id))
    .limit(limit ?? -1);
}

const toContestRow = (
  row: Awaited<ReturnType<typeof simulatedContests>>[number],
  solvedCount: number
): UpsolvingContestRow => ({
  ...row,
  solvedCount,
  averageSolvePercentage: row.averageSolvePercentage === null ? null : Math.round(row.averageSolvePercentage),
  updatedAt: row.updatedAt.toISOString()
});

export const getUpsolvingContests = async (
  database: DatabaseService,
  appUserId: number,
  limit?: number
): Promise<Pick<UpsolvingOverview, "contests">> => {
  // Match overview's preview boundary before dropping contests without profile submissions.
  const simulated = simulatedContests(database, appUserId, limit).as("simulated");
  const rows = await database.db.select({
    contest: {
      id: simulated.id, judge: simulated.judge, judgeId: simulated.judgeId,
      name: simulated.name, link: simulated.link, updatedAt: simulated.updatedAt,
      durationSeconds: simulated.durationSeconds,
      problemCount: simulated.problemCount, averageSolvePercentage: simulated.averageSolvePercentage
    },
    solvedCount: countDistinct(sql`case when ${submissions.status} = ${SUBMISSION_STATUSES.AC} then ${submissions.problemId} end`)
  })
    .from(simulated)
    .innerJoin(problems, and(isNull(problems.appUserId), eq(problems.contestId, simulated.id)))
    .innerJoin(submissions, eq(submissions.problemId, problems.id))
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, submissions.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .groupBy(simulated.id)
    .orderBy(desc(simulated.updatedAt), asc(simulated.name), asc(simulated.id))
    .all();
  return { contests: rows.map(({ contest, solvedCount }) => toContestRow(contest, solvedCount)) };
};

const problemFields = (database: DatabaseService, appUserId: number) => ({
  contestId: contests.id,
  contestName: contests.name,
  ...problemMetadata(database, appUserId),
  manualStatus: appUserProblemReviews.status,
  judge: contests.judge,
  problemId: problems.id,
  problemJudgeId: problems.judgeId,
  problemName: problems.name,
  problemLink: problems.link,
  solvePercentage: problems.solvePercentage,
  rating: problems.rating
});

type ProblemResult = Omit<UpsolvingProblemRow, "status"> & {
  readonly manualStatus: UpsolvingProblemStatus | null;
};

function toProblemRow(row: ProblemResult, hasAccepted: boolean, attempted: boolean, hasContestSubmission: boolean): UpsolvingProblemRow {
  const status: UpsolvingProblemStatus = hasAccepted
    ? UPSOLVING_PROBLEM_STATUSES.Solved
    : row.manualStatus ?? (attempted
      ? UPSOLVING_PROBLEM_STATUSES.Attempted
      : hasContestSubmission
        ? UPSOLVING_PROBLEM_STATUSES.Upsolved
        : UPSOLVING_PROBLEM_STATUSES.New);

  return {
    tags: row.tags?.toSorted(),
    contestName: row.contestName,
    judge: row.judge,
    problemJudgeId: row.problemJudgeId,
    problemName: row.problemName.trim() || row.problemJudgeId,
    problemLink: row.problemLink,
    solvePercentage: row.solvePercentage,
    rating: row.rating,
    friendSolvedCount: row.friendSolvedCount,
    status
  };
}

// Apply exclusions before LIMIT, otherwise skipped easy rows can fill a preview.
// An attempt (including an acceptance) or a personal status always takes priority.
function includedInUpsolving(database: DatabaseService, appUserId: number) {
  const cutoffs = practiceCutoffs(database, appUserId);
  const profiles = rosterIds(database, appUserId, USER_TYPES.Profile);
  const submitted = database.db.select({ id: submissions.id }).from(submissions)
    .where(and(eq(submissions.problemId, problems.id), inArray(submissions.userId, profiles)));
  const manual = database.db.select({ id: appUserProblemReviews.problemId }).from(appUserProblemReviews)
    .where(and(eq(appUserProblemReviews.appUserId, appUserId), eq(appUserProblemReviews.problemId, problems.id)));
  const skipped = database.db.select({ id: problems.id }).from(cutoffs)
    .innerJoin(problems, eq(problems.contestId, cutoffs.contestId))
    .where(and(gt(problems.rating, 0), lte(problems.rating, cutoffs.cutoff), notExists(submitted), notExists(manual)));
  return notInArray(problems.id, skipped);
}

const problemOrder = () => [desc(contests.updatedAt), asc(contests.name), asc(problems.rating), asc(problems.judgeId), asc(problems.id)];

export async function getUpsolvingProblemPreview(database: DatabaseService, appUserId: number, limit = 50) {
  const profiles = rosterIds(database, appUserId, USER_TYPES.Profile);
  const simulated = database.db.select({ id: userContestStates.contestId })
    .from(userContestStates)
    .where(and(eq(userContestStates.simulated, true), inArray(userContestStates.userId, profiles)));
  // Limit IDs first so the metadata and submission probes run only for visible candidates.
  const candidates = database.db.select({ id: problems.id })
    .from(problems)
    .innerJoin(contests, eq(contests.id, problems.contestId))
    .where(and(isNull(problems.appUserId), inArray(problems.contestId, simulated), includedInUpsolving(database, appUserId)))
    .orderBy(...problemOrder())
    .limit(limit);

  const profileSubmission = and(eq(submissions.problemId, problems.id), inArray(submissions.userId, profiles));
  const submitted = database.db.select({ id: submissions.problemId }).from(submissions)
    .where(profileSubmission);
  const accepted = database.db.select({ id: submissions.problemId }).from(submissions)
    .where(and(profileSubmission, eq(submissions.status, SUBMISSION_STATUSES.AC)));
  const sibling = alias(problems, "sibling");
  const submittedInContest = database.db.select({ id: sibling.id })
    .from(sibling)
    .innerJoin(submissions, eq(submissions.problemId, sibling.id))
    .where(and(isNull(sibling.appUserId), eq(sibling.contestId, contests.id), inArray(submissions.userId, profiles)));

  const rows = await database.db.select({
    ...problemFields(database, appUserId),
    accepted: sql`${exists(accepted)}`.mapWith(Boolean),
    attempted: sql`${exists(submitted)}`.mapWith(Boolean),
    participated: sql`${exists(submittedInContest)}`.mapWith(Boolean)
  })
    .from(problems)
    .innerJoin(contests, eq(contests.id, problems.contestId))
    .leftJoin(appUserProblemReviews, and(
      eq(appUserProblemReviews.appUserId, appUserId),
      eq(appUserProblemReviews.problemId, problems.id)
    ))
    .where(inArray(problems.id, candidates))
    .orderBy(...problemOrder())
    .all();
  return {
    rows: rows.map((row) => toProblemRow(row, row.accepted, row.attempted, row.participated))
      .filter((row) => row.status !== UPSOLVING_PROBLEM_STATUSES.New)
  };
}

export const getUpsolvingOverview = async (
  database: DatabaseService,
  appUserId: number,
  limit?: number
): Promise<UpsolvingOverview> => {
  const problemQuery = database.db
    .select(problemFields(database, appUserId))
    .from(userContestStates)
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, userContestStates.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .innerJoin(contests, eq(contests.id, userContestStates.contestId))
    .innerJoin(problems, and(isNull(problems.appUserId), eq(contests.id, problems.contestId)))
    .leftJoin(appUserProblemReviews, and(
      eq(appUserProblemReviews.appUserId, appUserId),
      eq(appUserProblemReviews.problemId, problems.id)
    ))
    .where(and(eq(userContestStates.simulated, true), includedInUpsolving(database, appUserId)))
    .groupBy(problems.id)
    .orderBy(...problemOrder())
    .limit(limit ?? -1);

  const submissionQuery = database.db
    .select({
      contestId: sql<number>`${problems.contestId}`,
      problemId: submissions.problemId,
      acceptedCount: sum(eq(submissions.status, SUBMISSION_STATUSES.AC)).mapWith(Number)
    })
    .from(submissions)
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, submissions.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .innerJoin(problems, and(isNull(problems.appUserId), eq(problems.id, submissions.problemId)))
    .groupBy(submissions.problemId);

  const [problemRows, submissionRows, contestRows] = await database.db.batch([
    problemQuery, submissionQuery, simulatedContests(database, appUserId, limit)
  ]);
  const submissionStateByProblemId = new Map<number, boolean>();
  const contestIdsWithSubmissions = new Set<number>();
  for (const row of submissionRows) {
    contestIdsWithSubmissions.add(row.contestId);
    submissionStateByProblemId.set(row.problemId, row.acceptedCount > 0);
  }

  const rows = problemRows.map((row) => {
    const submission = submissionStateByProblemId.get(row.problemId);
    return toProblemRow(row, submission === true, submission !== undefined, contestIdsWithSubmissions.has(row.contestId));
  }).filter((row) => row.status !== UPSOLVING_PROBLEM_STATUSES.New);

  const solvedCountByContestId = new Map<number, number>();
  for (const row of submissionRows) {
    if (row.acceptedCount > 0) {
      solvedCountByContestId.set(
        row.contestId,
        (solvedCountByContestId.get(row.contestId) ?? 0) + 1
      );
    }
  }

  return {
    rows,
    contests: contestRows
      .filter((row) => contestIdsWithSubmissions.has(row.id))
      .map((row) => toContestRow(row, solvedCountByContestId.get(row.id) ?? 0)),
    summary: {
      contestCount: contestIdsWithSubmissions.size,
      problemCount: rows.length,
      solvedCount: rows.filter((row) => row.status === UPSOLVING_PROBLEM_STATUSES.Solved).length,
      attemptedCount: rows.filter((row) => row.status === UPSOLVING_PROBLEM_STATUSES.Attempted).length
    }
  };
};
