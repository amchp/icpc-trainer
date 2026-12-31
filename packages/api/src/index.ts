export { refreshUpsolvingComparisons } from "./contestDetail.js";
export type { ContestTimeline, ContestRun, PeerStats, TimelineProblem, TimelineSubmission } from "./contestDetail.js";
export type { ProblemCatalog, PersonalProblems, ProblemSnapshot, ProblemVersions } from "./problemSnapshot.js";
export { recordPracticeImports } from "./practiceImports.js";
export { rebuildProblemProgress } from "./problemProgress.js";
import { APP_SERVICE_ID, type HealthStatus } from "@icpc-trainer/shared";
import type { DatabaseService } from "@icpc-trainer/db";
import { initTRPC } from "@trpc/server";
import { Effect } from "effect";

import { createAccountRouter } from "./account.js";
import type { AppUser } from "./appUsers.js";
import {
  createCredentialsRouter,
  type CredentialStatus,
  type SaveCredentialsInput
} from "./credentials.js";
import {
  createContestFinderRouter,
  type FriendSubmissionSyncService
} from "./contestFinder.js";
import { createFindProblemsRouter } from "./findProblems.js";
import { createLeetcodeRouter, type FetchClistSolves } from "./leetcode.js";
import { createPrivateProblemsRouter } from "./privateProblems.js";
import { createFriendsRouter } from "./friends.js";
import { createJudgesRouter, type JudgeSyncService } from "./judges.js";
import { createLearningProgressRouter } from "./learningProgress.js";
import { createLeaderboardRouter } from "./leaderboard.js";
import {
  createUpsolvingRouter,
  type UpsolvingContestRow,
  type UpsolvingOverview,
  type UpsolvingProblemRow,
  type UpsolvingProblemStatus
} from "./upsolving.js";
export type { JournalEntry } from "./problemJournal.js";
import { createProblemJournalRouter } from "./problemJournal.js";
import { createRecapRouter } from "./recap.js";
export type { RecapMember, RecapSubmission } from "./recap.js";
import { createProfilesRouter, type ProfilesRoster } from "./profiles.js";

export interface JudgeCredentialValidationService {
  readonly validateCredentials: (input: SaveCredentialsInput) => Promise<void>;
}

export type CredentialStatusEvent =
  | {
      readonly type: "snapshot";
      readonly appUserId: number;
      readonly status: CredentialStatus;
      readonly occurredAt: string;
    }
  | {
      readonly type: "changed";
      readonly appUserId: number;
      readonly status: CredentialStatus;
      readonly occurredAt: string;
    };

export interface CredentialStatusEventService {
  readonly publish: (event: CredentialStatusEvent) => void;
  readonly subscribe: () => AsyncIterable<CredentialStatusEvent>;
}

export interface Analytics {
  capture(params: { distinctId: string; event: string; properties?: Record<string, unknown> }): void;
  identify(params: { distinctId: string; properties?: Record<string, unknown> }): void;
  captureException(error: unknown, distinctId?: string): void;
}

export interface ApiContext {
  readonly database: DatabaseService;
  readonly fetchClistSolves?: FetchClistSolves;
  readonly judges: JudgeCredentialValidationService & Partial<JudgeSyncService> & Partial<FriendSubmissionSyncService>;
  readonly credentialEvents?: CredentialStatusEventService;
  readonly appUser?: AppUser;
  readonly reviewUrl?: string;
  readonly canManageClass?: boolean;
  readonly analytics?: Analytics;
}

const t = initTRPC.context<ApiContext>().create();

export const appRouter = t.router({
  account: createAccountRouter(t),
  health: t.router({
    ping: t.procedure.query(async ({ ctx }): Promise<HealthStatus> => {
      const database = await Effect.runPromise(ctx.database.healthCheck);

      return {
        ok: true,
        service: APP_SERVICE_ID,
        database,
        timestamp: new Date().toISOString()
      };
    })
  }),
  credentials: createCredentialsRouter(t),
  contestFinder: createContestFinderRouter(t),
  findProblems: createFindProblemsRouter(t),
  privateProblems: createPrivateProblemsRouter(t),
  leetcode: createLeetcodeRouter(t),
  friends: createFriendsRouter(t),
  judges: createJudgesRouter(t),
  learningProgress: createLearningProgressRouter(t),
  leaderboard: createLeaderboardRouter(t),
  recap: createRecapRouter(t),
  problemJournal: createProblemJournalRouter(t),
  profiles: createProfilesRouter(t),
  upsolving: createUpsolvingRouter(t)
});

export type AppRouter = typeof appRouter;

export type {
  AppUser
} from "./appUsers.js";

export type {
  AppDataStatus
} from "./account.js";

export {
  AppUserIdTag,
  upsertAppUser,
  requireAppUser
} from "./appUsers.js";

export type {
  CredentialStatus,
  SaveCredentialsInput,
} from "./credentials.js";

export {
  clearStoredCredentials,
  getQojCatalogSessions,
  getStoredCodeforcesCredentials,
  getStoredQojCredentials
} from "./storedCredentials.js";

export type {
  ContestFinderOverview,
  ContestFinderRow,
  FriendSubmissionSyncEvent,
  FriendSubmissionSyncInput,
  FriendSubmissionSyncObserveEvent,
  FriendSubmissionSyncProviderState,
  FriendSubmissionSyncResult,
  FriendSubmissionSyncService,
  FriendSubmissionSyncStatus,
  FriendSubmissionSyncWarning,
} from "./contestFinder.js";

export type {
  FindProblemRow,
  FindProblemsOverview
} from "./findProblems.js";

export type {
  FriendsRoster,
} from "./friends.js";

export type { LearningProgressRow } from "./learningProgress.js";

export type {
  ClassCandidateRow,
  ClassMemberRow,
  LeaderboardListResult,
  LeaderboardRow,
  LeaderboardScope
} from "./leaderboard.js";

export type {
  StoredCodeforcesCredentials,
  StoredQojCredentials
} from "./storedCredentials.js";

export type {
  AppScopedJudgeSyncInput,
  JudgeSyncEvent,
  JudgeSyncInput,
  JudgeSyncObserveEvent,
  JudgeSyncProviderState,
  JudgeSyncService,
  JudgeSyncStepState,
  JudgeSyncSummary
} from "./judges.js";

export {
  judgeSyncInputSchema,
  JudgeSyncEventType,
  JudgeSyncStep,
  SyncRunStatus,
  SyncStepStatus
} from "./judges.js";

export type { JudgeProvider } from "./judgeProvider.js";

export type {
  RefetchContestInput,
  UpsolvingContestRow,
  UpsolvingOverview,
  UpsolvingProblemRow,
  UpsolvingProblemStatus
} from "./upsolving.js";

export type {
  ProfilesRoster
} from "./profiles.js";
