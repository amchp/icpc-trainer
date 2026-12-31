import {
  AppUserIdTag,
  rebuildProblemProgress,
  recordPracticeImports,
  type AppScopedJudgeSyncInput,
  type JudgeSyncEvent,
  JudgeSyncStep
} from "@icpc-trainer/api";
import { type DatabaseService, type DatabaseServiceTag } from "@icpc-trainer/db";
import { JUDGES, SYNC_OPERATION_PHASES, USER_TYPES } from "@icpc-trainer/shared";
import { Effect } from "effect";

import type {
  JudgeContest,
  GetSubmissionsOptions,
  JudgeSubmission
} from "../judges.js";
import { isGymContestId } from "../contestLinks.js";
import { syncContest } from "./catalogImport.js";
import { upsertExistingContestParticipations } from "../contestParticipation.js";
import {
  emptySummary,
  finalEvent,
  syncOperationErrorEvent,
  syncEffect
} from "./events.js";
import {
  getSyncUsers,
  missingProblemAfterContestSyncError,
  retryPendingSubmissions,
  syncUserSubmissions,
  type PendingSubmission
} from "./persistence.js";
import {
  createJudgeSyncRunner
} from "./runtime.js";
import { syncCodeforcesFriendSubmissions } from "./codeforcesFriendSubmissions.js";
import { fetchCodeforcesSubmissionHistory } from "./submissionHistory.js";
import {
  createSyncStepProgress,
  startedEvent,
  type EmitSyncEvent
} from "./progress.js";

export interface CodeforcesSyncOperations {
  readonly getContest: (contestId: string) => Effect.Effect<JudgeContest, unknown, DatabaseServiceTag | AppUserIdTag>;
  readonly getSubmissions: (
    options?: GetSubmissionsOptions
  ) => Effect.Effect<ReadonlyArray<JudgeSubmission>, unknown, DatabaseServiceTag | AppUserIdTag>;
}

const runCodeforcesSyncProgram = (
  database: DatabaseService,
  input: AppScopedJudgeSyncInput,
  operations: CodeforcesSyncOperations,
  emit: EmitSyncEvent
): Effect.Effect<void, never, AppUserIdTag> =>
  Effect.gen(function* () {
    const provider = input.provider;
    const judgeId = JUDGES.Codeforces;
    const summary = emptySummary();
    const syncUsersResult = yield* Effect.either(getSyncUsers(database, input.appUserId, judgeId, provider));

    if (syncUsersResult._tag === "Left") {
      summary.errors += 1;
      yield* emit(syncOperationErrorEvent(syncUsersResult.left, 0, 0));
      yield* emit(finalEvent(provider, 0, summary));
      return;
    }

    const syncUsers = syncUsersResult.right;
    // A profile may import several missing contests. Build its progress once after all retries.
    const deferredProgress = new Set<number>();
    const pendingSubmissionsByContest = new Map<string, PendingSubmission[]>();
    yield* emit(startedEvent(provider));

    const submissionProgress = createSyncStepProgress(
      provider,
      JudgeSyncStep.Submissions,
      syncUsers.length,
      emit
    );
    yield* submissionProgress.start();

    for (const [index, user] of syncUsers.entries()) {
      yield* submissionProgress.running(index, user.username);

      if (user.role === USER_TYPES.Friend) {
        const result = yield* Effect.either(syncCodeforcesFriendSubmissions(database, user, operations.getSubmissions));
        if (result._tag === "Left") {
          summary.errors += 1;
          yield* emit(syncOperationErrorEvent(result.left, submissionProgress.stepsTotal, submissionProgress.stepsLeft()));
        } else {
          summary.usersProcessed += 1;
          summary.submissionsFetched += result.right.fetched;
          summary.submissionsInserted += result.right.inserted;
          summary.submissionsUpdated += result.right.updated;
          summary.submissionsSkipped += result.right.skipped;
        }
        yield* submissionProgress.completeCurrent(user.username);
        continue;
      }

      const userSubmissionsResult = yield* Effect.either(
        fetchCodeforcesSubmissionHistory(database, user, operations.getSubmissions)
      );

      if (userSubmissionsResult._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(
          userSubmissionsResult.left,
          submissionProgress.stepsTotal,
          submissionProgress.stepsLeft()
        ));
        yield* submissionProgress.completeCurrent(user.username);
        continue;
      }

      const userSyncResult = yield* Effect.either(
        syncUserSubmissions(database, provider, judgeId, user, {
          queueMissingSubmissions: true,
          deferredProgress,
          userSubmissions: userSubmissionsResult.right.submissions
        })
      );

      if (userSyncResult._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(
          userSyncResult.left,
          submissionProgress.stepsTotal,
          submissionProgress.stepsLeft()
        ));
      } else {
        summary.usersProcessed += 1;
        summary.submissionsFetched += userSubmissionsResult.right.fetched;
        summary.submissionsInserted += userSyncResult.right.inserted;
        summary.submissionsUpdated += userSyncResult.right.updated;
        summary.submissionsSkipped += userSyncResult.right.skipped + userSubmissionsResult.right.skipped;

        for (const pending of userSyncResult.right.pendingSubmissions) {
          const id = pending.submission.judgeContestId;
          if (id === undefined || !isGymContestId(Number(id))) continue;
          const group = pendingSubmissionsByContest.get(id) ?? [];
          group.push(pending);
          pendingSubmissionsByContest.set(id, group);
        }
      }

      yield* submissionProgress.completeCurrent(user.username);
    }

    const contestIds = [...pendingSubmissionsByContest]
      .filter(([, entries]) => new Set(entries.map(entry => entry.submission.judgeProblemId)).size >= 2)
      .map(([contestJudgeId]) => contestJudgeId)
      .sort((left, right) => Number(left) - Number(right));
    const contestProgress = createSyncStepProgress(
      provider,
      JudgeSyncStep.Contests,
      contestIds.length,
      emit
    );
    yield* contestProgress.start();

    for (const [index, contestJudgeId] of contestIds.entries()) {
      yield* contestProgress.running(index, contestJudgeId);

      const contestSyncResult = yield* Effect.either(
        syncContest(database, judgeId, contestJudgeId, operations.getContest)
      );

      if (contestSyncResult._tag === "Left") {
        summary.errors += 1;
        yield* contestProgress.completeCurrent(contestJudgeId);
        yield* emit(syncOperationErrorEvent(
          contestSyncResult.left,
          contestProgress.stepsTotal,
          contestProgress.stepsLeft()
        ));
        continue;
      }

      const pending = pendingSubmissionsByContest.get(contestJudgeId) ?? [];
      pendingSubmissionsByContest.delete(contestJudgeId);
      const groups = Map.groupBy(pending, entry => entry.user.id);
      const participations = [...groups.values()].map(entries => ({
        user: entries[0]!.user,
        contestJudgeId,
        submissions: entries.map(entry => entry.submission)
      }));
      const participationResult = yield* Effect.either(upsertExistingContestParticipations(
        database,
        provider,
        judgeId,
        participations
      ));
      if (participationResult._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(
          participationResult.left,
          contestProgress.stepsTotal,
          contestProgress.stepsLeft()
        ));
      }

      const retryResult = yield* Effect.either(
        retryPendingSubmissions(database, provider, judgeId, participations, deferredProgress)
      );
      if (retryResult._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(
          retryResult.left,
          contestProgress.stepsTotal,
          contestProgress.stepsLeft()
        ));
      } else {
        summary.submissionsInserted += retryResult.right.inserted;
        summary.submissionsUpdated += retryResult.right.updated;
        summary.submissionsSkipped = Math.max(summary.submissionsSkipped - retryResult.right.processed, 0);
        for (const missing of retryResult.right.missingSubmissions) {
          summary.errors += 1;
          yield* emit(syncOperationErrorEvent(
            missingProblemAfterContestSyncError(provider, missing),
            contestProgress.stepsTotal,
            contestProgress.stepsLeft()
          ));
        }
      }

      summary.contestsSynced += 1;
      yield* contestProgress.completeCurrent(contestJudgeId);
    }

    if (deferredProgress.size) {
      const result = yield* Effect.either(syncEffect({
        provider, phase: SYNC_OPERATION_PHASES.Database, action: "rebuild problem progress"
      }, () => rebuildProblemProgress(database, [...deferredProgress])));
      if (result._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(result.left, contestProgress.stepsTotal, 0));
      }
    }
    if (summary.errors === 0 && syncUsers.some(user => user.role === USER_TYPES.Profile)) {
      const result = yield* Effect.either(syncEffect({
        provider, phase: SYNC_OPERATION_PHASES.Database, action: "record practice imports"
      }, () => recordPracticeImports(database, input.appUserId)));
      if (result._tag === "Left") {
        summary.errors += 1;
        yield* emit(syncOperationErrorEvent(result.left, contestProgress.stepsTotal, 0));
      }
    }
    yield* emit(finalEvent(provider, contestProgress.stepsTotal, summary));
  });

export async function* createCodeforcesJudgeSync(
  database: DatabaseService,
  input: AppScopedJudgeSyncInput,
  operations: CodeforcesSyncOperations
): AsyncIterable<JudgeSyncEvent> {
  yield* createJudgeSyncRunner((emit) =>
    runCodeforcesSyncProgram(database, input, operations, emit).pipe(
      Effect.provideService(AppUserIdTag, input.appUserId)
    )
  );
}
