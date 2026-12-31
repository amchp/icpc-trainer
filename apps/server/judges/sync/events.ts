import {
  AppUserIdTag,
  type JudgeSyncEvent,
  type JudgeSyncInput,
  type JudgeSyncSummary,
  JudgeSyncEventType,
  JudgeSyncStep
} from "@icpc-trainer/api";
import { type DatabaseService, DatabaseServiceTag } from "@icpc-trainer/db";
import {
  LOCALIZED_MESSAGE_CODES,
  SYNC_ERROR_PHASES,
  SYNC_OPERATION_PHASES,
  type SyncOperationPhase
} from "@icpc-trainer/shared";
import { Data, Effect } from "effect";

import { formatJudgeError, isJudgeError } from "../../src/judgeErrorFormatting.js";

export type MutableJudgeSyncSummary = {
  -readonly [Key in keyof JudgeSyncSummary]: JudgeSyncSummary[Key];
};

export interface SyncOperationContext {
  readonly provider: JudgeSyncInput["provider"];
  readonly phase: SyncOperationPhase;
  readonly step?: JudgeSyncStep;
  readonly action: string;
  readonly userHandle?: string;
  readonly contestJudgeId?: string;
  readonly judgeId?: string;
}

type JudgeSyncErrorPhase = JudgeSyncStep | SYNC_ERROR_PHASES;

export class SyncOperationError extends Data.TaggedError("SyncOperationError")<SyncOperationContext & {
  readonly cause: unknown;
}> {}

export const emptySummary = (): MutableJudgeSyncSummary => ({
  usersProcessed: 0,
  submissionsFetched: 0,
  submissionsInserted: 0,
  submissionsUpdated: 0,
  submissionsSkipped: 0,
  contestsSynced: 0,
  regularContestsImported: 0,
  regularProblemsImported: 0,
  regularPendingSubmissionsRetried: 0,
  errors: 0
});

const rawErrorMessage = (error: unknown): string => {
  if (isJudgeError(error)) {
    return formatJudgeError(error);
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (error === undefined || error === null || String(error).trim() === "") {
    return "Unknown error.";
  }

  return String(error);
};

const syncErrorMessage = (
  provider: JudgeSyncInput["provider"],
  error: unknown
) => ({
  code: LOCALIZED_MESSAGE_CODES.SyncOperationFailed,
  params: { judge: provider },
  technicalDetail: rawErrorMessage(error)
} as const);

const eventPhase = (phase: SyncOperationPhase): JudgeSyncErrorPhase =>
  phase === SYNC_OPERATION_PHASES.Submissions
    ? JudgeSyncStep.Submissions
    : phase === SYNC_OPERATION_PHASES.Contests
      ? JudgeSyncStep.Contests
      : phase === SYNC_OPERATION_PHASES.RegularCatalog
        ? JudgeSyncStep.RegularCatalog
        : SYNC_ERROR_PHASES.Database;

export const syncOperationErrorEvent = (
  error: SyncOperationError,
  stepsTotal: number,
  stepsLeft: number
): JudgeSyncEvent => ({
  type: JudgeSyncEventType.Error,
  provider: error.provider,
  phase: eventPhase(error.phase),
  step: error.step,
  message: syncErrorMessage(error.provider, error.cause),
  userHandle: error.userHandle,
  contestJudgeId: error.contestJudgeId,
  judgeId: error.judgeId,
  stepsTotal,
  stepsLeft
});

export const syncEffect = <A>(
  context: SyncOperationContext,
  run: () => A | Promise<A>
): Effect.Effect<A, SyncOperationError> =>
  Effect.tryPromise({
    try: () => Promise.resolve(run()),
    catch: (cause) => new SyncOperationError({ ...context, cause })
  });

export const runJudgeOperation = <A>(
  database: DatabaseService,
  context: SyncOperationContext,
  effect: Effect.Effect<A, unknown, DatabaseServiceTag | AppUserIdTag>
): Effect.Effect<A, SyncOperationError, AppUserIdTag> =>
  Effect.provideService(effect, DatabaseServiceTag, database).pipe(
    Effect.mapError((cause) => new SyncOperationError({ ...context, cause }))
  );

export const finalEvent = (
  provider: JudgeSyncInput["provider"],
  stepsTotal: number,
  summary: JudgeSyncSummary
): JudgeSyncEvent => ({
  type: JudgeSyncEventType.Completed,
  provider,
  stepsTotal,
  stepsLeft: 0,
  summary
});
