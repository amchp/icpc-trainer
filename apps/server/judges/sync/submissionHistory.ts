import { AppUserIdTag, JudgeSyncStep } from "@icpc-trainer/api";
import { chunks, excludedColumn, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService, type DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { SYNC_OPERATION_PHASES } from "@icpc-trainer/shared";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import type { GetSubmissionsOptions, JudgeSubmission } from "../judges.js";
import { runJudgeOperation, syncEffect } from "./events.js";
import type { SyncUser } from "./persistence.js";

const { judgeSubmissionHistory } = schema;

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
  const history = yield* syncEffect(context, () => database.db.select()
    .from(judgeSubmissionHistory).where(eq(judgeSubmissionHistory.userId, user.id)).all());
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

  yield* syncEffect(context, async () => {
    const writes = chunks(fetched, SQLITE_BINDING_CHUNK_SIZE).map((batch) =>
      database.db.insert(judgeSubmissionHistory).values(batch.map((submission) => ({
        userId: user.id,
        judgeId: submission.judgeId,
        judgeContestId: submission.judgeContestId,
        judgeProblemId: submission.judgeProblemId,
        problemName: submission.problemName,
        status: submission.verdict,
        submittedAt: submission.submittedAt,
        isPending: submission.isPending ?? false
      }))).onConflictDoUpdate({
        target: [judgeSubmissionHistory.userId, judgeSubmissionHistory.judgeId],
        set: { status: excludedColumn("status"), isPending: excludedColumn("is_pending") }
      }));
    const [first, ...rest] = writes;
    if (first !== undefined) await database.db.batch([first, ...rest]);
  });

  const byId = new Map<string, JudgeSubmission>(history.map((submission) => [submission.judgeId, {
    judgeId: submission.judgeId,
    judgeContestId: submission.judgeContestId ?? undefined,
    judgeProblemId: submission.judgeProblemId,
    problemName: submission.problemName,
    verdict: submission.status,
    submittedAt: submission.submittedAt,
    isPending: submission.isPending
  }]));
  for (const submission of fetched) byId.set(submission.judgeId, submission);
  return { fetched: fetched.length, submissions: [...byId.values()].filter((submission) => !submission.isPending) };
});
