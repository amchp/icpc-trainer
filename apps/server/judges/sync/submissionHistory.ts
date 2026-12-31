import { AppUserIdTag, JudgeSyncStep } from "@icpc-trainer/api";
import { chunks, excludedColumn, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService, type DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SYNC_OPERATION_PHASES } from "@icpc-trainer/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import { randomUUID } from "node:crypto";

import type { GetSubmissionsOptions, JudgeSubmission } from "../judges.js";
import { runJudgeOperation, syncEffect } from "./events.js";
import type { SyncUser } from "./persistence.js";

const { judgeSubmissionHistory, submissions, problems, userContestStates } = schema;

function historyQuery({ db }: DatabaseService, userId: number) {
  const h = judgeSubmissionHistory;
  return db.select({
    judgeId: sql`${h.judgeId}`.mapWith(h.judgeId),
    isPending: sql`${h.isPending}`.mapWith(h.isPending),
    contest: sql<string | null>`${h.judgeContestId}`,
    mapped: sql`${submissions.status} = ${h.status} and ${problems.judgeId} = ${h.judgeProblemId}
      and ${submissions.submittedAt} = ${h.submittedAt}
      and ${userContestStates.updatedAt} >= ${submissions.updatedAt}`.mapWith(Boolean)
  })
    // Stale stats can cause a full scan per history row. The states index
    // is the composite primary key from migration 0000 (user_id, contest_id).
    .from(sql`${h} indexed by history_user_time_idx`)
    .leftJoin(sql`${submissions} indexed by submissions_judge_id_judge_user_unique`,
      and(eq(submissions.userId, h.userId), eq(submissions.judge, JUDGES.Codeforces), eq(submissions.judgeId, h.judgeId)))
    .leftJoin(problems, and(isNull(problems.appUserId), eq(problems.id, submissions.problemId)))
    .leftJoin(sql`${userContestStates} indexed by sqlite_autoindex_user_contest_states_1`,
      and(eq(userContestStates.userId, h.userId), eq(userContestStates.contestId, problems.contestId)))
    .where(eq(h.userId, userId));
}

type History = Awaited<ReturnType<typeof historyQuery>>;
type HistoryCache = {
  rows: number;
  entries: Map<number, { token: string; history: History }>;
};
const historyCaches = new WeakMap<DatabaseService, HistoryCache>();
const maxCachedRows = 100_000;

// Skip the marker round trip when this process already knows it wrote rows.
// The database triggers are authoritative for other writers and failed syncs.
export function forgetHistory(database: DatabaseService, userId: number) {
  const cache = historyCaches.get(database);
  const entry = cache?.entries.get(userId);
  if (cache && entry) {
    cache.rows -= entry.history.length;
    cache.entries.delete(userId);
  }
}

// Only cache pagination and repair metadata. Changed contests still load their
// full history, and unmapped rows are retried even when this snapshot is reused.
async function readHistory(database: DatabaseService, userId: number): Promise<History> {
  const { db } = database;
  const versions = schema.trainingVersions;
  const scope = "cf-history";
  const marker = () => db.select({ token: versions.token }).from(versions)
    .where(and(eq(versions.scope, scope), eq(versions.owner, userId)));
  let cache = historyCaches.get(database);
  if (!cache) {
    cache = { rows: 0, entries: new Map() };
    historyCaches.set(database, cache);
  }
  const { entries } = cache;
  const cached = entries.get(userId);
  if (cached && (await marker().get())?.token === cached.token) {
    return cached.history;
  }

  // The marker and the join must describe the same transaction. A concurrent
  // sync invalidates this token through migration 0019, including on rollback
  // to older API code that knows nothing about the cache.
  const [, markers, history] = await db.batch([
    db.insert(versions).values({ scope, owner: userId, token: randomUUID() }).onConflictDoNothing(),
    marker(),
    historyQuery(database, userId)
  ]);
  forgetHistory(database, userId);
  if (history.length && history.length <= maxCachedRows && markers[0]) {
    while (cache.rows + history.length > maxCachedRows) {
      forgetHistory(database, entries.keys().next().value!);
    }
    entries.set(userId, { token: markers[0].token, history });
    cache.rows += history.length;
  }
  return history;
}

// Keep unmapped submissions too: a known submission can safely stop pagination
// without preventing a later sync from importing its contest and problems.
export const fetchCodeforcesSubmissionHistory = (
  database: DatabaseService,
  user: SyncUser,
  getSubmissions: (options?: GetSubmissionsOptions) => Effect.Effect<readonly JudgeSubmission[], unknown, DatabaseServiceTag | AppUserIdTag>,
  role: "profile" | "friend" = "profile"
) => Effect.gen(function* () {
  const context = {
    provider: "codeforces" as const,
    phase: SYNC_OPERATION_PHASES.Database,
    action: `submission history for user ${user.username}`,
    userHandle: user.username
  };
  const h = judgeSubmissionHistory;
  const history = yield* syncEffect(context, () => readHistory(database, user.id));
  // Keep fetching through outstanding verdicts even if newer submissions are final.
  const oldestPendingId = history.reduce((oldest, submission) =>
    submission.isPending ? Math.min(oldest, Number(submission.judgeId)) : oldest, Infinity);
  const knownSubmissionIds = new Set(history
    .filter((submission) => oldestPendingId === Infinity || Number(submission.judgeId) < oldestPendingId)
    .map((submission) => submission.judgeId));
  const fetched = yield* runJudgeOperation(database, {
    ...context,
    phase: SYNC_OPERATION_PHASES.Submissions,
    step: JudgeSyncStep.Submissions
  }, getSubmissions({
    userHandle: user.username,
    ...(knownSubmissionIds.size === 0 ? {} : { knownSubmissionIds })
  }));

  yield* syncEffect(context, () => saveSubmissionHistory(database, user, fetched));

  // Include prior submissions for touched contests so incremental friend pages
  // cannot erase participation. A normal unchanged sync stops after the ID query.
  const changed = new Set(fetched.map(row => row.judgeContestId));
  const affected = new Set(changed);
  for (const row of history) {
    if (!row.isPending && !row.mapped) affected.add(row.contest ?? undefined);
  }
  const incoming = new Set(fetched.map(row => row.judgeId));
  // Retrying a missing problem must not replace full participation with
  // mapped-only totals, even if another account syncs this handle as a profile.
  // Fresh pages still need a full refresh, even when only a pending
  // submission changed the contest's practice status.
  const mappedRetry = (row: History[number]) => row.mapped && !changed.has(row.contest ?? undefined);
  const earlier = history.filter(row => (role === "friend" || !mappedRetry(row))
    && !incoming.has(row.judgeId) && affected.has(row.contest ?? undefined));
  const byId = new Map<string, JudgeSubmission>();
  for (const batch of chunks(earlier, SQLITE_BINDING_CHUNK_SIZE)) {
    const saved = yield* syncEffect(context, () => database.db.select().from(h)
      .where(and(eq(h.userId, user.id), inArray(h.judgeId, batch.map(row => row.judgeId)))).all());
    for (const row of saved) byId.set(row.judgeId, {
      judgeId: row.judgeId, judgeContestId: row.judgeContestId ?? undefined,
      judgeProblemId: row.judgeProblemId, problemName: row.problemName, verdict: row.status,
      submittedAt: row.submittedAt, isPending: row.isPending, isPractice: row.isPractice
    });
  }
  for (const submission of fetched) byId.set(submission.judgeId, submission);
  const alreadyMapped = new Set(earlier.filter(mappedRetry).map(row => row.judgeId));
  const participation = [...byId.values()].filter(row => !row.isPending);
  const toMap = participation.filter(row => !alreadyMapped.has(row.judgeId));
  const skipped = history.filter(row => !row.isPending && !byId.has(row.judgeId)).length
    + participation.length - toMap.length;
  return { fetched: fetched.length, skipped, submissions: toMap, participation };
});

export async function saveSubmissionHistory(database: DatabaseService, user: SyncUser, fetched: readonly JudgeSubmission[]) {
  const writes = chunks(fetched, SQLITE_BINDING_CHUNK_SIZE).map((batch) =>
    database.db.insert(judgeSubmissionHistory).values(batch.map((submission) => ({
      userId: user.id,
      judgeId: submission.judgeId,
      judgeContestId: submission.judgeContestId,
      judgeProblemId: submission.judgeProblemId,
      problemName: submission.problemName,
      status: submission.verdict,
      isPractice: submission.isPractice ?? false,
      virtualStartSeconds: submission.virtualStartSeconds,
      virtualTeamId: submission.virtualTeamId,
      submittedAt: submission.submittedAt,
      isPending: submission.isPending ?? false
    }))).onConflictDoUpdate({
      target: [judgeSubmissionHistory.userId, judgeSubmissionHistory.judgeId],
      set: {
        status: excludedColumn("status"), isPending: excludedColumn("is_pending"),
        judgeProblemId: excludedColumn("judge_problem_id"), judgeContestId: excludedColumn("judge_contest_id"),
        isPractice: excludedColumn("is_practice"),
        virtualStartSeconds: excludedColumn("virtual_start_seconds"),
        virtualTeamId: excludedColumn("virtual_team_id"),
        submittedAt: excludedColumn("submitted_at")
      }
    }));
  const [first, ...rest] = writes;
  if (first !== undefined) {
    await database.db.batch([first, ...rest]);
    forgetHistory(database, user.id);
  }
}
