import {
  AppUserIdTag,
  rebuildProblemProgress,
  recordPracticeImports,
  type AppScopedJudgeSyncInput,
  type JudgeSyncEvent,
  type JudgeSyncInput,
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
import {
  upsertExistingContestParticipations,
  type ExistingContestParticipationInput
} from "../contestParticipation.js";
import {
  emptySummary,
  finalEvent,
  runJudgeOperation,
  syncOperationErrorEvent,
  syncEffect,
  type SyncOperationError
} from "./events.js";
import {
  getSyncUsers,
  missingProblemAfterContestSyncError,
  retryPendingSubmissions,
  syncUserSubmissions,
  upsertFetchedContest,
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

const CODEFORCES_GYM_CONTEST_ID_MIN = 100000;
const CODEFORCES_GYM_CONTEST_ID_MAX = 200000;
const CODEFORCES_GYM_CONTEST_URL = "https://codeforces.com/gym";
const CODEFORCES_REGULAR_CONTEST_URL = "https://codeforces.com/contest";

export interface CodeforcesSyncOperations {
  readonly getContest: (contestId: string) => Effect.Effect<JudgeContest, unknown, DatabaseServiceTag | AppUserIdTag>;
  readonly getSubmissions: (
    options?: GetSubmissionsOptions
  ) => Effect.Effect<ReadonlyArray<JudgeSubmission>, unknown, DatabaseServiceTag | AppUserIdTag>;
}

const isGymContestJudgeId = (contestJudgeId: string): boolean => {
  const contestId = Number(contestJudgeId);
  return Number.isInteger(contestId) &&
    contestId >= CODEFORCES_GYM_CONTEST_ID_MIN &&
    contestId <= CODEFORCES_GYM_CONTEST_ID_MAX;
};

const pendingContestParticipations = (
  contestJudgeId: string,
  pendingSubmissions: readonly PendingSubmission[]
): ExistingContestParticipationInput[] => {
  const submissionsByUser = new Map<number, {
    readonly user: PendingSubmission["user"];
    readonly submissions: JudgeSubmission[];
  }>();

  for (const pending of pendingSubmissions) {
    const entry = submissionsByUser.get(pending.user.id) ?? {
      user: pending.user,
      submissions: []
    };
    entry.submissions.push(pending.submission);
    submissionsByUser.set(pending.user.id, entry);
  }

  return [...submissionsByUser.values()].map(({ user, submissions }) => ({
    user,
    contestJudgeId,
    submissions
  }));
};


const codeforcesContestLink = (contestJudgeId: string): string =>
  isGymContestJudgeId(contestJudgeId)
    ? `${CODEFORCES_GYM_CONTEST_URL}/${encodeURIComponent(contestJudgeId)}`
    : `${CODEFORCES_REGULAR_CONTEST_URL}/${encodeURIComponent(contestJudgeId)}`;

const withCodeforcesContestLink = (contest: JudgeContest): JudgeContest => ({
  ...contest,
  link: contest.link ?? codeforcesContestLink(contest.judgeId)
});

export const syncCodeforcesContest = (
  database: DatabaseService,
  provider: JudgeSyncInput["provider"],
  contestJudgeId: string,
  operations: CodeforcesSyncOperations
): Effect.Effect<number, SyncOperationError, AppUserIdTag> =>
  Effect.gen(function* () {
    const contest = yield* runJudgeOperation(database, {
      provider,
      phase: SYNC_OPERATION_PHASES.Contests,
      step: JudgeSyncStep.Contests,
      action: `contest ${contestJudgeId}`,
      contestJudgeId
    }, operations.getContest(contestJudgeId));

    return yield* upsertFetchedContest(database, provider, JUDGES.Codeforces, withCodeforcesContestLink(contest));
  });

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
    const missingProblemIdsByContest = new Map<string, Set<string>>();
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
          if (pending.submission.judgeContestId === undefined) {
            continue;
          }

          const pendingSubmissions = pendingSubmissionsByContest.get(pending.submission.judgeContestId) ?? [];
          pendingSubmissions.push(pending);
          pendingSubmissionsByContest.set(pending.submission.judgeContestId, pendingSubmissions);

          const missingProblemIds = missingProblemIdsByContest.get(pending.submission.judgeContestId) ?? new Set<string>();
          missingProblemIds.add(pending.submission.judgeProblemId);
          missingProblemIdsByContest.set(pending.submission.judgeContestId, missingProblemIds);
        }
      }

      yield* submissionProgress.completeCurrent(user.username);
    }

    const contestIds = [...missingProblemIdsByContest.entries()]
      .filter(([contestJudgeId]) => isGymContestJudgeId(contestJudgeId))
      .filter(([, problemIds]) => problemIds.size >= 2)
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
        syncCodeforcesContest(database, provider, contestJudgeId, operations)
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

      const pendingSubmissions = pendingSubmissionsByContest.get(contestJudgeId) ?? [];
      pendingSubmissionsByContest.delete(contestJudgeId);
      const participationResult = yield* Effect.either(upsertExistingContestParticipations(
        database,
        provider,
        judgeId,
        pendingContestParticipations(contestJudgeId, pendingSubmissions)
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
        retryPendingSubmissions(database, provider, judgeId, pendingSubmissions, deferredProgress)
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
