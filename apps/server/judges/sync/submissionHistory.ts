import { AppUserIdTag, JudgeSyncStep } from "@icpc-trainer/api";
import { chunks, excludedColumn, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService, type DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SYNC_OPERATION_PHASES } from "@icpc-trainer/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { GetSubmissionsOptions, JudgeSubmission } from "../judges.js";
import { runJudgeOperation, syncEffect } from "./events.js";
import type { SyncUser } from "./persistence.js";

const { judgeSubmissionHistory, submissions, problems, userContestStates } = schema;

// Keep unmapped submissions too: a known submission can safely stop pagination
// without preventing a later sync from importing its contest and problems.
export const fetchCodeforcesSubmissionHistory = (
  database: DatabaseService,
  user: SyncUser,
  getSubmissions: (options?: GetSubmissionsOptions) => Effect.Effect<readonly JudgeSubmission[], unknown, DatabaseServiceTag | AppUserIdTag>
) => Effect.gen(function* () {
  const context = {
    provider: "codeforces" as const,
    phase: SYNC_OPERATION_PHASES.Database,
    action: `submission history for user ${user.username}`,
    userHandle: user.username
  };
  // The pagination boundary needs IDs, not every historical problem name and
  // timestamp. Preserve unresolved mappings and interrupted contest-state writes.
  const h = judgeSubmissionHistory;
  const history = yield* syncEffect(context, () => database.db.select({
    judgeId: h.judgeId, isPending: h.isPending, contest: h.judgeContestId,
    mapped: sql`${submissions.status} = ${h.status} and ${problems.judgeId} = ${h.judgeProblemId}
      and ${submissions.submittedAt} = ${h.submittedAt}
      and ${userContestStates.updatedAt} >= ${submissions.updatedAt}`.mapWith(Boolean)
  }).from(h)
    .leftJoin(submissions, and(eq(submissions.userId, h.userId), eq(submissions.judge, JUDGES.Codeforces),
      eq(submissions.judgeId, h.judgeId)))
    .leftJoin(problems, and(isNull(problems.appUserId), eq(problems.id, submissions.problemId)))
    .leftJoin(userContestStates, and(eq(userContestStates.userId, h.userId),
      eq(userContestStates.contestId, problems.contestId)))
    .where(eq(h.userId, user.id)).all());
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
  const affected = new Set(fetched.map(row => row.judgeContestId));
  for (const row of history) {
    if (!row.isPending && !row.mapped) affected.add(row.contest ?? undefined);
  }
  const incoming = new Set(fetched.map(row => row.judgeId));
  const earlier = history.filter(row => !incoming.has(row.judgeId) && affected.has(row.contest ?? undefined));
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
  const skipped = history.filter(row => !row.isPending && !byId.has(row.judgeId)).length;
  return { fetched: fetched.length, skipped, submissions: [...byId.values()].filter(row => !row.isPending) };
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
  if (first !== undefined) await database.db.batch([first, ...rest]);
}
