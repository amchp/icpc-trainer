import type { QueryClient, QueryKey } from "@tanstack/react-query";

export const tablePreview = { limit: 50 } as const;
export const trainingStaleTime = 5 * 60_000;

export const queryKeys = {
  accountLocale: (userId: string | null | undefined) => ["account", "locale", userId ?? "anonymous"] as const,
  accountDataStatus: ["account", "dataStatus"] as const,
  recap: ["recap"] as const,
  recapActivity: ["recap", "activity"] as const,
  contestDetail: ["contestFinder", "detail"] as const,
  contestFinderOverview: ["contestFinder", "overview"] as const,
  privateProblems: ["privateProblems", "list"] as const,
  journal: ["findProblems", "journalIndex"] as const,
  revisits: ["findProblems", "journalIndex", "revisits"] as const,
  journalEntry: (id: number) => ["findProblems", "journalEntry", id] as const,
  firstSolves: ["findProblems", "firstSolves"] as const,
  leetcodeReviews: ["findProblems", "leetcodeReviews"] as const,
  leetcodeImports: ["findProblems", "leetcodeImports"] as const,
  leetcodeProgress: ["findProblems", "leetcodeProgress"] as const,
  leetcodeCatalog: ["findProblems", "leetcode"] as const,
  leetcodeTopics: ["leetcodeTopics"] as const,
  problemTeam: ["findProblems", "team"] as const,
  problemSnapshot: ["findProblems", "snapshot"] as const,
  findProblemsOverview: ["findProblems", "overview"] as const,
  friendsRoster: ["friends", "roster"] as const,
  healthPing: ["health", "ping"] as const,
  learningProgress: (userId: string | null | undefined) => ["learningProgress", userId ?? "anonymous", "list"] as const,
  learningProgressStart: (userId: string | null | undefined) => ["learningProgress", userId ?? "anonymous", "start"] as const,
  learningProgressSetStatus: (userId: string | null | undefined) => ["learningProgress", userId ?? "anonymous", "setStatus"] as const,
  leaderboardRoot: ["leaderboard"] as const,
  leaderboardList: (input: {
    readonly scope: string;
    readonly judge?: string;
    readonly startAt?: string;
    readonly endAtExclusive?: string;
  }) => ["leaderboard", "list", input] as const,
  leaderboardClassMembers: ["leaderboard", "classMembers"] as const,
  leaderboardClassCandidates: (query: string, judge?: string) =>
    ["leaderboard", "classCandidates", query, judge ?? "all"] as const,
  profilesRoster: ["profiles", "roster"] as const,
  upsolvingContests: ["upsolving", "contests"] as const,
  upsolvingOverview: ["upsolving", "overview"] as const
};

const authenticatedQueryRoots = new Set([
  "account",
  "contestFinder",
  "findProblems",
  "friends",
  "learningProgress",
  "leaderboard",
  "privateProblems",
  "recap",
  "profiles",
  "upsolving"
]);

export const clearAuthenticatedQueryCache = (queryClient: QueryClient): void => {
  queryClient.removeQueries({
    predicate: (query) => authenticatedQueryRoots.has(String(query.queryKey[0]))
  });
};

const invalidate = (queryClient: QueryClient, queryKeysToInvalidate: readonly QueryKey[]): void => {
  for (const queryKey of queryKeysToInvalidate) {
    // A prefetch can otherwise commit pre-sync data after invalidation.
    if (
      queryKey === queryKeys.recap || queryKey === queryKeys.firstSolves || queryKey === queryKeys.journal ||
      queryKey === queryKeys.problemTeam || queryKey === queryKeys.problemSnapshot || queryKey === queryKeys.findProblemsOverview ||
      queryKey === queryKeys.upsolvingOverview
    ) {
      void queryClient.cancelQueries({ queryKey });
    }
    void queryClient.invalidateQueries({ queryKey });
  }
};

export const invalidateAfterJudgeSync = (queryClient: QueryClient): void => {
  invalidate(queryClient, [
    queryKeys.accountDataStatus,
    queryKeys.recap,
    queryKeys.contestDetail,
    queryKeys.contestFinderOverview,
    queryKeys.findProblemsOverview,
    queryKeys.firstSolves,
    queryKeys.journal,
    queryKeys.problemSnapshot,
    queryKeys.problemTeam,
    queryKeys.leaderboardRoot,
    queryKeys.profilesRoster,
    queryKeys.upsolvingContests,
    queryKeys.upsolvingOverview
  ]);
};

export const invalidateAfterFriendSubmissionSync = (queryClient: QueryClient): void => {
  invalidate(queryClient, [
    queryKeys.recap,
    queryKeys.contestDetail,
    queryKeys.contestFinderOverview,
    queryKeys.findProblemsOverview,
    queryKeys.problemSnapshot,
    queryKeys.leaderboardRoot,
    queryKeys.upsolvingOverview
  ]);
};

export const invalidateAfterProfilesRosterChange = (queryClient: QueryClient): void => {
  invalidate(queryClient, [
    queryKeys.accountDataStatus,
    queryKeys.recap,
    queryKeys.contestDetail,
    queryKeys.contestFinderOverview,
    queryKeys.findProblemsOverview,
    queryKeys.firstSolves,
    queryKeys.journal,
    queryKeys.problemSnapshot,
    queryKeys.problemTeam,
    queryKeys.leaderboardRoot,
    queryKeys.upsolvingContests,
    queryKeys.upsolvingOverview
  ]);
};

export const invalidateAfterFriendRosterChange = (queryClient: QueryClient): void => {
  invalidate(queryClient, [
    queryKeys.recap,
    queryKeys.contestDetail,
    queryKeys.contestFinderOverview,
    queryKeys.findProblemsOverview,
    queryKeys.problemSnapshot,
    queryKeys.leaderboardRoot,
    queryKeys.upsolvingOverview
  ]);
};
