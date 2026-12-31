import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { clearAuthenticatedQueryCache, invalidateAfterFriendRosterChange, invalidateAfterFriendSubmissionSync, invalidateAfterJudgeSync, invalidateAfterProfilesRosterChange, queryKeys } from "./queryKeys.js";

describe("authenticated query cache lifecycle", () => {
  it("refreshes cached contest timelines and team progress after syncing or changing a profile", () => {
    const client = new QueryClient();
    const key = [...queryKeys.contestDetail, "codeforces", "42"];
    for (const invalidate of [invalidateAfterJudgeSync, invalidateAfterProfilesRosterChange, invalidateAfterFriendSubmissionSync, invalidateAfterFriendRosterChange]) {
      client.setQueryData(key, { name: "Cup" });
      client.setQueryData(queryKeys.problemTeam, { members: [] });
      invalidate(client);
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      expect(client.getQueryState(queryKeys.problemTeam)?.isInvalidated).toBe(
        invalidate === invalidateAfterJudgeSync || invalidate === invalidateAfterProfilesRosterChange
      );
    }
  });

  it("removes every user-owned cache while retaining public health data", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.profilesRoster, { users: [{ username: "private-profiles-user" }] });
    queryClient.setQueryData(queryKeys.friendsRoster, { users: [{ username: "private-friend" }] });
    queryClient.setQueryData(queryKeys.findProblemsOverview, { rows: [{ problemJudgeId: "secret" }] });
    queryClient.setQueryData(queryKeys.upsolvingOverview, { rows: [{ problemJudgeId: "private" }] });
    queryClient.setQueryData(queryKeys.contestFinderOverview, { contests: [{ id: 1 }] });
    queryClient.setQueryData(queryKeys.learningProgress("user-a"), [{ guideId: "programming-fundamentals" }]);
    queryClient.setQueryData(queryKeys.accountLocale("user-a"), { locale: "es" });
    queryClient.setQueryData(queryKeys.leaderboardList({ scope: "all" }), { rows: [{ username: "private" }] });
    queryClient.setQueryData(queryKeys.problemSnapshot, { personal: { manual: { 1: "review_later" } } });
    queryClient.setQueryData([...queryKeys.recap, "activity"], [{ handle: "private" }]);
    queryClient.setQueryData(queryKeys.healthPing, { ok: true });

    clearAuthenticatedQueryCache(queryClient);

    expect(queryClient.getQueryData(queryKeys.profilesRoster)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.friendsRoster)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.findProblemsOverview)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.upsolvingOverview)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.contestFinderOverview)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.learningProgress("user-a"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.accountLocale("user-a"))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.leaderboardList({ scope: "all" }))).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.problemSnapshot)).toBeUndefined();
    expect(queryClient.getQueryData([...queryKeys.recap, "activity"])).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.healthPing)).toEqual({ ok: true });
  });
});
