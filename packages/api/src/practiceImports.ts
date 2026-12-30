import { chunks, schema, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService } from "@icpc-trainer/db";
import { practiceLevel, USER_TYPES } from "@icpc-trainer/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { rosterIds } from "./problemMetadata.js";
import { decodeProgress, rebuildProblemProgress } from "./problemProgress.js";
import { practiceSignals } from "./practiceSignals.js";

const { contests, problems, users,
  userContestStates: states, practiceImports: imports, problemProgress } = schema;

// Require positive evidence across the current Profiles, even if only one
// Profile reached the two-problem threshold. A clock or unknown mode wins.
function practiceOnly(database: DatabaseService, appUserId: number) {
  return database.db.select({ id: states.contestId }).from(states)
    .where(inArray(states.userId, rosterIds(database, appUserId, USER_TYPES.Profile)))
    .groupBy(states.contestId)
    .having(sql`min(${states.practiceOnly}) = 1 and max(${states.simulated}) = 1`);
}

// Recheck the evidence on reads so a later timed run immediately restores
// missed problems, including for other viewers sharing the same judge handle.
export function practiceCutoffs(database: DatabaseService, appUserId: number) {
  return database.db.select({ contestId: imports.contestId, cutoff: imports.cutoff })
    .from(imports)
    .where(and(eq(imports.appUserId, appUserId), inArray(imports.contestId, practiceOnly(database, appUserId))))
    .as("practice_cutoffs");
}

export async function recordPracticeImports(database: DatabaseService, appUserId: number) {
  const { db } = database;
  const profiles = rosterIds(database, appUserId, USER_TYPES.Profile);
  const simulated = db.select({ id: states.contestId }).from(states)
    .where(and(eq(states.simulated, true), inArray(states.userId, profiles)));
  const fresh = await db.select({ contestId: contests.id }).from(contests)
    .leftJoin(imports, and(eq(imports.appUserId, appUserId), eq(imports.contestId, contests.id)))
    .where(and(isNull(imports.contestId), inArray(contests.id, practiceOnly(database, appUserId))));
  if (!fresh.length) return;

  // Replay the same rated tasks and five-hour runs as Score. Solves-only and
  // starter fallbacks are provisional and never used to suppress a problem.
  const [tasks, handles] = await db.batch([
    db.select({ id: problems.id, contest: problems.contestId, rating: problems.rating }).from(problems)
      .where(and(isNull(problems.appUserId), inArray(problems.contestId, simulated))),
    db.select({ userId: users.id, progress: problemProgress }).from(users)
      .leftJoin(problemProgress, eq(problemProgress.userId, users.id)).where(inArray(users.id, profiles))
  ]);
  const contestsByProblem = new Map<number, number>();
  const ratings = new Map<number, Map<number, number>>();
  for (const { id, contest, rating } of tasks) {
    if (contest == null) continue;
    contestsByProblem.set(id, contest);
    if (rating <= 0) continue;
    const group = ratings.get(contest) ?? new Map<number, number>();
    group.set(id, rating);
    ratings.set(contest, group);
  }
  const signals = practiceSignals(contestsByProblem, new Set(ratings.keys()));
  const missing: number[] = [];
  for (const { userId, progress } of handles) {
    const attempts = progress && decodeProgress(progress);
    if (attempts) signals.include(attempts, true);
    else missing.push(userId);
  }
  for (const attempts of (await rebuildProblemProgress(database, missing)).values()) signals.include(attempts, true);
  const level = practiceLevel(signals.result(), ratings, [], Date.now());
  const cutoff = level.source === "contests" ? Math.max(0, level.rating - 400) : 0;
  for (const batch of chunks(fresh, SQLITE_BINDING_CHUNK_SIZE)) {
    await db.insert(imports).values(batch.map(({ contestId }) => ({ appUserId, contestId, cutoff })))
      .onConflictDoNothing();
  }
}
