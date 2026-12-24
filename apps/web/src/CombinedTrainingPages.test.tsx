import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { saveCatalog } from "./problemCatalogStorage.js";
import type { CompleteSnapshot } from "./problemSnapshot.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invalidateAfterJudgeSync, queryKeys } from "./queryKeys.js";
import { ProblemsPage } from "./ProblemsPage.js";
import { HomePage } from "./HomePage.js";
import { TrainingContestsPage } from "./TrainingContestsPage.js";

const api = vi.hoisted(() => ({
  snapshot: vi.fn(),
  catalog: vi.fn(),
  upsolving: vi.fn(),
  preview: vi.fn(),
  finder: vi.fn(),
  simulated: vi.fn(),
  save: vi.fn(),
  error: vi.fn(),
}));
vi.mock("./trpc.js", () => ({
  trpc: {
    findProblems: { snapshot: { query: api.snapshot }, overview: { query: api.catalog } },
    upsolving: {
      overview: { query: api.upsolving },
      problemPreview: { query: api.preview },
      contests: { query: api.simulated },
      setProblemStatus: { mutate: api.save },
    },
    contestFinder: { overview: { query: api.finder } },
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search: _search, ...rest }: { children: ReactNode; to: string; search?: unknown }) =>
    <a href={to} {...rest}>{children}</a>,
}));
vi.mock("./ConnectedJudgesContext.js", () => ({
  useConnectedJudges: () => ({ status: "ready", hasConnectedJudge: true }),
}));
vi.mock("./Toaster.js", () => ({ useToaster: () => ({ error: api.error }) }));
vi.mock("./useFriendSubmissionSync.js", () => ({
  useFriendSubmissionSync: () => ({ states: [] }),
}));
const problem = {
  problemJudgeId: "100A",
  problemName: "Shared problem",
  contestName: "Practice",
  problemLink: "https://codeforces.com/contest/100/problem/A",
  rating: 1200,
  solvePercentage: 50,
  friendSolvedCount: 2,
  tags: ["dp"],
};
const catalog = {
  rows: [{ ...problem, contestLink: "https://codeforces.com/contest/100" }],
  tags: [{ name: "dp", count: 1 }],
  ratingRange: { min: 1200, max: 1200 },
};
const overview = {
  rows: [{ ...problem, judge: "codeforces", status: "attempted" }],
  contests: [],
  summary: {
    contestCount: 1,
    problemCount: 1,
    solvedCount: 0,
    attemptedCount: 1,
  },
};
const snapshot: CompleteSnapshot = {
  versions: { catalog: "catalog", statistics: "statistics", personal: "personal" },
  catalog: { contests: { 1: "Practice" }, tags: ["dp"],
    problems: [[7, 1, "100A", "Shared problem", problem.problemLink, [0]]] },
  statistics: [[1200, 50]],
  personal: {
    attempted: "AQ==", solved: "AA==", friendCounts: [2], simulated: [1], manual: {},
    extra: { contests: {}, tags: [], problems: [] }, extraStatistics: []
  }
};
const mount = (children: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
};
beforeEach(() => {
  vi.resetAllMocks();
  api.snapshot.mockResolvedValue(snapshot);
  api.preview.mockResolvedValue({ rows: [] });
});
afterEach(cleanup);

it("uses the stored catalog without previews and revalidates private state after sync", async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  try {
    await saveCatalog(snapshot);
    const { versions, personal } = snapshot;
    api.snapshot.mockResolvedValueOnce({ versions, personal }).mockResolvedValueOnce({ versions });
    const client = mount(<ProblemsPage />);
    expect(await screen.findByText("Attempted")).toBeInTheDocument();
    expect(api.snapshot.mock.calls[0]![0]).toEqual({ catalog: "catalog", statistics: "statistics" });
    const before = client.getQueryData(queryKeys.problemSnapshot);
    act(() => invalidateAfterJudgeSync(client));
    await waitFor(() => expect(api.snapshot).toHaveBeenCalledTimes(2));
    expect(api.snapshot.mock.calls[1]![0]).toEqual(versions);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(client.getQueryData(queryKeys.problemSnapshot)).toBe(before);
    expect(api.catalog).not.toHaveBeenCalled();
    expect(api.preview).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("saves, switches and reverts manual status without refetching the catalog", async () => {
  api.snapshot.mockResolvedValue({ ...snapshot, personal: { ...snapshot.personal, attempted: "AA==", simulated: [] } });
  api.catalog.mockResolvedValue(catalog);
  api.save.mockResolvedValue({ ok: true });
  mount(<ProblemsPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  const review = await screen.findByRole("button", {
    name: "Review Shared problem later",
  });
  fireEvent.click(review);
  await waitFor(() =>
    expect(api.save).toHaveBeenLastCalledWith({
      judge: "codeforces",
      problemJudgeId: "100A",
      status: "review_later",
    }),
  );
  expect(await screen.findByText("In review")).toBeInTheDocument();
  const progress = screen.getByRole("button", {
    name: "Mark Shared problem as In Progress",
  });
  await waitFor(() => expect(progress).toBeEnabled());
  fireEvent.click(progress);
  expect(await screen.findByText("In Progress")).toBeInTheDocument();
  const revert = screen.getByRole("button", {
    name: "Revert Shared problem to standard status",
  });
  await waitFor(() => expect(revert).toBeEnabled());
  fireEvent.click(revert);
  await waitFor(() =>
    expect(api.save).toHaveBeenLastCalledWith({
      judge: "codeforces",
      problemJudgeId: "100A",
      status: null,
    }),
  );
  expect(await screen.findByText("New")).toBeInTheDocument();
  expect(api.upsolving).not.toHaveBeenCalled();
  expect(api.snapshot).toHaveBeenCalledTimes(1);
});

it("updates a shared row after saving without downloading either full list again", async () => {
  api.catalog.mockResolvedValue(catalog);
  api.save.mockResolvedValue({ ok: true });
  const client = mount(<ProblemsPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Review Shared problem later" }));
  expect(await screen.findByText("In review")).toBeInTheDocument();
  expect(client.getQueryData(queryKeys.problemSnapshot)).toMatchObject({
    personal: { manual: { 7: "review_later" } }
  });
  expect(api.catalog).toHaveBeenCalledTimes(1);
  expect(api.snapshot).toHaveBeenCalledTimes(1);
  expect(api.upsolving).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Revert Shared problem to standard status" }));
  expect(await screen.findByText("Attempted")).toBeInTheDocument();
  expect(api.snapshot).toHaveBeenCalledTimes(1);
});

it("discards an older full response when the preview is edited during loading", async () => {
  api.catalog.mockResolvedValue(catalog);
  api.snapshot.mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue({ ...snapshot, personal: { ...snapshot.personal, manual: { 7: "review_later" } } });
  api.save.mockResolvedValue({ ok: true });
  mount(<ProblemsPage />);
  await screen.findByRole("button", { name: "Review Shared problem later" });
  fireEvent.click(screen.getByRole("button", { name: "Review Shared problem later" }));
  expect(await screen.findByText("In review")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  expect(api.snapshot).toHaveBeenCalledTimes(2);
});

it("renders catalog rows while upsolving loads, then merges status and enables random", async () => {
  let finish!: (value: typeof snapshot) => void;
  const full = new Promise<typeof snapshot>((resolve) => {
    finish = resolve;
  });
  api.catalog.mockResolvedValue(catalog);
  api.snapshot.mockReturnValue(full);
  mount(<ProblemsPage />);
  expect(
    await screen.findByRole("link", { name: "A. Shared problem" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Random" })).toBeDisabled();
  expect(screen.getByRole("searchbox")).toBeEnabled();
  await waitFor(() => expect(api.snapshot).toHaveBeenCalledTimes(1));
  expect(api.preview).toHaveBeenCalledWith({ limit: 50 });
  await act(async () => finish(snapshot));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Random" })).toBeEnabled(),
  );
  expect(
    screen.getAllByRole("link", { name: "A. Shared problem" }),
  ).toHaveLength(1);
  expect(screen.getByText("Attempted")).toBeInTheDocument();
});

it("keeps available preview rows when loading the snapshot fails and supports retry", async () => {
  api.snapshot.mockRejectedValueOnce(new Error("Snapshot unavailable"));
  api.preview.mockResolvedValue(overview);
  api.catalog.mockRejectedValue(new Error("Catalog unavailable"));
  mount(<ProblemsPage />);
  expect(
    await screen.findByRole("link", { name: "A. Shared problem" }),
  ).toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("Problems:");
  expect(screen.getByRole("button", { name: "Random" })).toBeDisabled();
  api.catalog.mockResolvedValue(catalog);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Random" })).toBeEnabled(),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("keeps simulated contests visible when discovery fails and retries independently", async () => {
  api.finder.mockRejectedValue(new Error("Discovery unavailable"));
  api.simulated.mockResolvedValue({
    contests: [
      {
        id: 1,
        judge: "codeforces",
        judgeId: "100",
        name: "Profiles contest",
        link: "https://codeforces.com/contest/100",
        problemCount: 4,
        solvedCount: 2,
      },
    ],
  });
  mount(<TrainingContestsPage />);
  expect(
    await screen.findByRole("link", { name: "Profiles contest" }),
  ).toBeInTheDocument();
  await waitFor(() => expect(api.simulated).toHaveBeenCalledTimes(2));
  expect(api.upsolving).not.toHaveBeenCalled();
  expect(await screen.findByRole("alert")).toHaveTextContent("Find a Contest:");
  api.finder.mockResolvedValue({
    contests: [
      {
        id: 2,
        judge: "qoj",
        judgeId: "200",
        name: "Friend contest",
        link: "https://qoj.ac/contest/200",
        friendCount: 1,
        handles: ["alice"],
      },
    ],
  });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("link", { name: "Friend contest" }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("2 contests")).toBeInTheDocument();
});

it.each(["empty", "older", "invalidated"] as const)(
  "reuses the fresher Problems result with an %s summary cache and refreshes on the next sync",
  async (state) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const contest = {
      id: 1, judge: "codeforces", judgeId: "100", name: "Cached contest",
      link: "https://codeforces.com/contest/100", problemCount: 4, solvedCount: 2,
    };
    const updatedAt = Date.now() - 10_000;
    if (state !== "empty") {
      client.setQueryData(queryKeys.upsolvingContests, {
        contests: [{ ...contest, name: "Old contest" }],
      }, { updatedAt: updatedAt - 10_000 });
      if (state === "invalidated") invalidateAfterJudgeSync(client);
    }
    client.setQueryData(queryKeys.upsolvingOverview, { ...overview, contests: [contest] }, { updatedAt });
    api.finder.mockResolvedValue({ contests: [] });
    api.simulated.mockResolvedValue({ contests: [{ ...contest, name: "Updated contest" }] });
    render(<QueryClientProvider client={client}><TrainingContestsPage /></QueryClientProvider>);
    expect(screen.getByRole("link", { name: "Cached contest" })).toBeInTheDocument();
    await waitFor(() => expect(client.getQueryState(queryKeys.upsolvingContests)?.dataUpdatedAt).toBe(updatedAt));
    expect(api.simulated).not.toHaveBeenCalled();
    act(() => invalidateAfterJudgeSync(client));
    expect(await screen.findByRole("link", { name: "Updated contest" })).toBeInTheDocument();
    expect(api.simulated).toHaveBeenCalledTimes(1);
    expect(api.upsolving).not.toHaveBeenCalled();
  },
);

it("starts no speculative requests on a flyby and reuses previews after sustained intent", async () => {
  const client = new QueryClient();
  const page = (child: ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  api.catalog.mockResolvedValue(catalog);
  vi.useFakeTimers();
  try {
    const { rerender } = render(page(<HomePage />));
    const problems = screen.getByRole("link", { name: "Find problems" });
    fireEvent.mouseEnter(problems);
    fireEvent.mouseLeave(problems);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.catalog).not.toHaveBeenCalled();
    fireEvent.focus(problems);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.catalog).toHaveBeenCalledTimes(1);
    expect(api.snapshot).not.toHaveBeenCalled();
    fireEvent.mouseEnter(screen.getByRole("link", { name: "Upsolving" }));
    await act(() => vi.advanceTimersByTimeAsync(500));
    rerender(page(<ProblemsPage />));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole("button", { name: "Random" })).toBeEnabled();
    expect(screen.getByText("Attempted")).toBeInTheDocument();
    expect(api.catalog).toHaveBeenCalledTimes(1);
    expect(api.snapshot).toHaveBeenCalledTimes(1);
    expect(api.preview).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("starts only previews on press and reuses them during immediate navigation", async () => {
  const client = new QueryClient();
  const page = (child: ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  api.catalog.mockResolvedValue(catalog);
  api.preview.mockResolvedValue({ rows: overview.rows });
  const { rerender } = render(page(<HomePage />));
  const link = screen.getByRole("link", { name: "Find problems" });
  fireEvent.pointerDown(link, { button: 0 });
  expect(api.preview).toHaveBeenCalledWith({ limit: 50 });
  expect(api.catalog).toHaveBeenCalledWith({ limit: 50 });
  expect(api.upsolving).not.toHaveBeenCalled();
  rerender(page(<ProblemsPage />));
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  expect(api.preview).toHaveBeenCalledTimes(1);
  expect(api.catalog).toHaveBeenCalledTimes(1);
  expect(api.snapshot).toHaveBeenCalledTimes(1);
});

it.each([false, true])("discards in-flight speculative data after sync (stale cache %s)", async (stale) => {
  let finish!: (data: typeof catalog) => void;
  const pending = new Promise<typeof catalog>((resolve) => { finish = resolve; });
  api.catalog.mockReturnValue(pending);
  vi.useFakeTimers();
  try {
    const client = mount(<HomePage />);
    const previous = stale ? { ...catalog, rows: [] } : undefined;
    if (previous) client.setQueryData(queryKeys.findProblemsOverview, previous, { updatedAt: 1 });
    fireEvent.mouseEnter(screen.getByRole("link", { name: "Find problems" }));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.catalog).toHaveBeenCalledTimes(1);
    invalidateAfterJudgeSync(client);
    await act(async () => finish(catalog));
    expect(client.getQueryData([...queryKeys.findProblemsOverview, { limit: 50 }])).toBeUndefined();
    expect(client.getQueryData(queryKeys.findProblemsOverview)).toEqual(previous);
    if (stale) expect(client.getQueryState(queryKeys.findProblemsOverview)?.isInvalidated).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

it("does not warm large lists when data saving is enabled or the link unmounts", async () => {
  vi.useFakeTimers();
  try {
    mount(<HomePage />);
    const link = screen.getByRole("link", { name: "Find problems" });
    vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
    fireEvent.mouseEnter(link);
    await act(() => vi.advanceTimersByTimeAsync(500));
    fireEvent.pointerDown(link, { button: 0 });
    vi.unstubAllGlobals();
    fireEvent.focus(link);
    cleanup();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(api.catalog).not.toHaveBeenCalled();
    expect(api.preview).not.toHaveBeenCalled();
    expect(api.upsolving).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
