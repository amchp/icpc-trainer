import { type DatabaseService, schema } from "@icpc-trainer/db";
import { USER_TYPES, type JudgeProvider } from "@icpc-trainer/shared";
import { and, count, desc, eq, notInArray, sql } from "drizzle-orm";

const { appUserJudgeUsers, contests, userContestStates, users } = schema;

export interface ContestFinderRow {
  readonly id: number;
  readonly judge: JudgeProvider;
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly durationSeconds: number | null;
  readonly participants: number | null;
  readonly stars: number | null;
  readonly friendCount: number;
  readonly handles: readonly string[];
}

export interface ContestFinderOverview {
  readonly contests: readonly ContestFinderRow[];
}

export const getContestFinderOverview = async (
  database: DatabaseService,
  appUserId: number,
  limit?: number
): Promise<ContestFinderOverview> => {
  const simulatedContestIds = database.db
    .select({ contestId: userContestStates.contestId })
    .from(userContestStates)
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, userContestStates.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Profile)
    ))
    .where(eq(userContestStates.simulated, true));
  const friendCount = count(users.id);

  const contestRows = await database.db
    .select({
      id: contests.id,
      judge: contests.judge,
      judgeId: contests.judgeId,
      name: contests.name,
      link: contests.link,
      durationSeconds: contests.durationSeconds,
      participants: contests.participants,
      stars: contests.stars,
      friendCount,
      handles: sql`json_group_array(${users.username})`
        .mapWith((value): string[] => JSON.parse(value).sort())
    })
    .from(userContestStates)
    .innerJoin(contests, eq(contests.id, userContestStates.contestId))
    .innerJoin(appUserJudgeUsers, and(
      eq(appUserJudgeUsers.userId, userContestStates.userId),
      eq(appUserJudgeUsers.appUserId, appUserId),
      eq(appUserJudgeUsers.role, USER_TYPES.Friend)
    ))
    .innerJoin(
      users,
      eq(users.id, userContestStates.userId)
    )
    .where(notInArray(contests.id, simulatedContestIds))
    .groupBy(contests.id)
    .orderBy(desc(friendCount), contests.judge, contests.name)
    .limit(limit ?? -1)
    .all();

  return { contests: contestRows };
};
