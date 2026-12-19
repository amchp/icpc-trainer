import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  lt,
  min,
  notExists,
  sql,
  type SQL
} from "drizzle-orm";

const { appUserJudgeUsers, classMembers, submissions, users } = schema;

export type LeaderboardScope = "all" | "profiles" | "friends" | "class";
export const LEADERBOARD_PAGE_SIZE = 50;

export interface LeaderboardListInput {
  readonly scope: LeaderboardScope;
  readonly judge?: JUDGES;
  readonly startAt?: Date;
  readonly endAtExclusive?: Date;
  readonly page?: number;
  readonly limit?: number;
}

export interface LeaderboardRow {
  readonly userId: number;
  readonly username: string;
  readonly judge: JUDGES;
  readonly solvedCount: number;
  readonly rank: number;
}

export interface LeaderboardRowsPage {
  readonly rows: readonly LeaderboardRow[];
  readonly totalRows: number;
}

export interface ClassMemberRow {
  readonly userId: number;
  readonly username: string;
  readonly judge: JUDGES;
  readonly allTimeSolvedCount: number;
  readonly addedAt: string;
}

export interface ClassCandidateRow {
  readonly userId: number;
  readonly username: string;
  readonly judge: JUDGES;
  readonly allTimeSolvedCount: number;
}

const firstAcceptedProblems = (database: DatabaseService) =>
  database.db
    .select({
      userId: submissions.userId,
      problemId: submissions.problemId,
      firstAcceptedAt: min(submissions.submittedAt)
        .mapWith(submissions.submittedAt)
        .as("first_accepted_at")
    })
    .from(submissions)
    .where(eq(submissions.status, SUBMISSION_STATUSES.AC))
    .groupBy(submissions.userId, submissions.problemId)
    .as("first_accepted_problems");

const scopeCondition = (
  database: DatabaseService,
  appUserId: number,
  scope: LeaderboardScope
): SQL | undefined => {
  if (scope === "all") {
    return undefined;
  }
  if (scope === "class") {
    return exists(
      database.db
        .select({ userId: classMembers.userId })
        .from(classMembers)
        .where(eq(classMembers.userId, users.id))
    );
  }

  return exists(
    database.db
      .select({ userId: appUserJudgeUsers.userId })
      .from(appUserJudgeUsers)
      .where(and(
        eq(appUserJudgeUsers.userId, users.id),
        eq(appUserJudgeUsers.appUserId, appUserId),
        eq(
          appUserJudgeUsers.role,
          scope === "profiles" ? USER_TYPES.Profile : USER_TYPES.Friend
        )
      ))
  );
};

export const listLeaderboardRows = async (
  database: DatabaseService,
  appUserId: number,
  input: LeaderboardListInput
): Promise<LeaderboardRowsPage> => {
  const scope = and(
    scopeCondition(database, appUserId, input.scope),
    input.judge === undefined ? undefined : eq(users.judge, input.judge)
  );
  const identity = { userId: users.id, username: users.username, judge: users.judge };
  const firstSolves = firstAcceptedProblems(database);
  const scores = input.startAt === undefined
    ? database.db
      .select({ ...identity, solvedCount: countDistinct(submissions.problemId).as("solved_count") })
      .from(submissions)
      .innerJoin(users, eq(users.id, submissions.userId))
      .where(and(scope, eq(submissions.status, SUBMISSION_STATUSES.AC)))
      .groupBy(users.id)
      .as("leaderboard_scores")
    : database.db
      .select({ ...identity, solvedCount: count().as("solved_count") })
      .from(users)
      .innerJoin(firstSolves, eq(firstSolves.userId, users.id))
      .where(and(
        scope,
        gte(firstSolves.firstAcceptedAt, input.startAt),
        lt(firstSolves.firstAcceptedAt, input.endAtExclusive!)
      ))
      .groupBy(users.id)
      .as("leaderboard_scores");

  const ranked = await database.db
    .select({
      userId: scores.userId,
      username: scores.username,
      judge: scores.judge,
      solvedCount: scores.solvedCount,
      rank: sql`rank() over (order by ${scores.solvedCount} desc)`.mapWith(Number),
      totalRows: sql`count(*) over ()`.mapWith(Number)
    })
    .from(scores)
    .orderBy(desc(scores.solvedCount), asc(scores.judge), sql`lower(${scores.username})`, asc(scores.username))
    .limit(input.limit ?? (input.page === undefined ? -1 : LEADERBOARD_PAGE_SIZE))
    .offset((input.page ?? 0) * (input.limit ?? LEADERBOARD_PAGE_SIZE))
    .all();

  // A page past the end has no row to carry the window count.
  const totalRows = ranked[0]?.totalRows ?? ((input.page ?? 0) === 0
    ? 0
    : (await database.db.select({ value: count() }).from(scores).get())?.value ?? 0);
  return { rows: ranked.map(({ totalRows, ...row }) => row), totalRows };
};

export const listClassMembers = async (
  database: DatabaseService
): Promise<ClassMemberRow[]> => {
  const firstSolves = firstAcceptedProblems(database);
  const rows = await database.db
    .select({
      userId: users.id,
      username: users.username,
      judge: users.judge,
      allTimeSolvedCount: count(firstSolves.problemId),
      addedAt: classMembers.createdAt
    })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .leftJoin(firstSolves, eq(firstSolves.userId, users.id))
    .groupBy(
      users.id,
      users.username,
      users.judge,
      classMembers.createdAt
    )
    .orderBy(asc(users.judge), sql`lower(${users.username})`, asc(users.username))
    .limit(100)
    .all();

  return rows.map((row) => ({
    ...row,
    addedAt: row.addedAt.toISOString()
  }));
};

export const searchClassCandidates = async (
  database: DatabaseService,
  query: string,
  judge?: JUDGES
): Promise<ClassCandidateRow[]> => {
  const normalized = query.trim();
  const firstSolves = firstAcceptedProblems(database);
  return database.db
    .select({
      userId: users.id,
      username: users.username,
      judge: users.judge,
      allTimeSolvedCount: count(firstSolves.problemId)
    })
    .from(users)
    .innerJoin(firstSolves, eq(firstSolves.userId, users.id))
    .where(and(
      judge === undefined ? undefined : eq(users.judge, judge),
      sql`instr(lower(${users.username}), lower(${normalized})) > 0`,
      notExists(
        database.db
          .select({ userId: classMembers.userId })
          .from(classMembers)
          .where(eq(classMembers.userId, users.id))
      )
    ))
    .groupBy(users.id, users.username, users.judge)
    .orderBy(
      sql`case when substr(lower(${users.username}), 1, length(lower(${normalized}))) = lower(${normalized}) then 0 else 1 end`,
      asc(users.judge),
      sql`lower(${users.username})`,
      asc(users.username)
    )
    .limit(25)
    .all();
};
