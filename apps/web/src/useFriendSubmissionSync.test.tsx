import type { FriendSubmissionSyncProviderState } from "@icpc-trainer/api";
import { PROVIDER_STATE_EVENT_TYPES } from "@icpc-trainer/shared";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { queryKeys } from "./queryKeys.js";
import { FriendSubmissionSyncProvider, useFriendSubmissionSync } from "./useFriendSubmissionSync.js";

const mocks = vi.hoisted(() => ({
  observers: new Map<string, { onData: (state: FriendSubmissionSyncProviderState) => void }>(),
  unsubscribe: vi.fn(),
  toaster: { error: vi.fn(), warning: vi.fn() }
}));

vi.mock("./trpc.js", () => ({ trpc: { contestFinder: {
  observeFriendSubmissionSync: { subscribe: vi.fn((
    { provider }: { provider: string },
    handlers: { onData: (state: FriendSubmissionSyncProviderState) => void }
  ) => {
    mocks.observers.set(provider, handlers);
    return { unsubscribe: mocks.unsubscribe };
  }) },
  syncFriendSubmissions: { mutate: vi.fn() }
} } }));
vi.mock("./Toaster.js", () => ({ useToaster: () => mocks.toaster }));

const state = (status: "running" | "completed"): FriendSubmissionSyncProviderState => ({
  type: PROVIDER_STATE_EVENT_TYPES.State,
  provider: "codeforces",
  status,
  progress: status === "completed" ? 100 : 0,
  stepsTotal: 1,
  stepsLeft: status === "completed" ? 0 : 1,
  current: null,
  friendsProcessed: status === "completed" ? 1 : 0,
  warnings: []
});

function FriendsRoute() {
  const sync = useFriendSubmissionSync();
  return <p>{sync.syncing ? "Syncing friends" : "Friends"}</p>;
}

beforeEach(() => {
  mocks.observers.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);

it("refreshes tables when sync finishes after leaving Friends, including subsequent syncs", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const leaderboardKey = queryKeys.leaderboardList({ scope: "friends" });
  const tableKeys = [
    leaderboardKey, queryKeys.contestFinderOverview, queryKeys.findProblemsOverview, queryKeys.upsolvingOverview
  ];
  for (const key of tableKeys) queryClient.setQueryData(key, []);
  const fetchLeaderboard = vi.fn().mockResolvedValue(["tourist: 1 solve"]);
  function LeaderboardRoute() {
    const query = useQuery({ queryKey: leaderboardKey, queryFn: fetchLeaderboard });
    return <p>{query.data?.join(", ") || "No solves"}</p>;
  }
  const app = (route: React.ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <FriendSubmissionSyncProvider>{route}</FriendSubmissionSyncProvider>
    </QueryClientProvider>
  );
  const { rerender, unmount } = render(app(<FriendsRoute />));
  act(() => mocks.observers.get("codeforces")!.onData(state("running")));
  expect(screen.getByText("Syncing friends")).toBeInTheDocument();

  rerender(app(<LeaderboardRoute />));
  expect(screen.getByText("No solves")).toBeInTheDocument();
  expect(mocks.unsubscribe).not.toHaveBeenCalled();
  act(() => mocks.observers.get("codeforces")!.onData(state("completed")));
  expect(await screen.findByText("tourist: 1 solve")).toBeInTheDocument();
  for (const key of tableKeys.slice(1)) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  expect(fetchLeaderboard).toHaveBeenCalledTimes(1);

  fetchLeaderboard.mockResolvedValue(["tourist: 2 solves"]);
  act(() => mocks.observers.get("codeforces")!.onData(state("running")));
  act(() => mocks.observers.get("codeforces")!.onData(state("completed")));
  await waitFor(() => expect(screen.getByText("tourist: 2 solves")).toBeInTheDocument());
  expect(fetchLeaderboard).toHaveBeenCalledTimes(2);
  unmount();
  expect(mocks.unsubscribe).toHaveBeenCalledTimes(2);
  queryClient.clear();
});
