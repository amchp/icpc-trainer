import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invalidateAfterJudgeSync, queryKeys } from "./queryKeys.js";
import { ProblemsPage } from "./ProblemsPage.js";
import { HomePage } from "./HomePage.js";
import { TrainingContestsPage } from "./TrainingContestsPage.js";

const api = vi.hoisted(() => ({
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
    findProblems: { overview: { query: api.catalog } },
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
const mount = (children: ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
};
beforeEach(() => {
  vi.resetAllMocks();
  api.preview.mockResolvedValue({ rows: [] });
});
afterEach(cleanup);

it("saves, switches, and reverts catalog status actions through refreshed catalog data", async () => {
  let status = "new";
  api.catalog.mockImplementation(async () => ({
    ...catalog,
    rows: catalog.rows.map((row) => ({ ...row, status })),
  }));
  api.upsolving.mockResolvedValue({ ...overview, rows: [] });
  api.save.mockImplementation(async (input) => {
    status = input.status ?? "new";
    return { ok: true };
  });
  mount(<ProblemsPage />);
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
  expect(api.upsolving.mock.calls.length).toBeGreaterThan(1);
});

it("updates a shared row after saving without downloading either full list again", async () => {
  api.catalog.mockResolvedValue(catalog);
  api.upsolving.mockResolvedValue(overview);
  api.save.mockResolvedValue({ ok: true });
  const client = mount(<ProblemsPage />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Review Shared problem later" }));
  expect(await screen.findByText("In review")).toBeInTheDocument();
  expect(client.getQueryData(queryKeys.findProblemsOverview)).toMatchObject({
    rows: [{ status: "review_later" }],
  });
  expect(client.getQueryData(queryKeys.upsolvingOverview)).toMatchObject({
    rows: [{ status: "review_later" }],
    summary: { attemptedCount: 0 },
  });
  expect(api.catalog).toHaveBeenCalledTimes(2);
  expect(api.upsolving).toHaveBeenCalledTimes(1);
});

it("discards an older full response when the preview is edited during loading", async () => {
  api.catalog.mockResolvedValueOnce(catalog)
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValue({ ...catalog, rows: [{ ...catalog.rows[0], status: "review_later" }] });
  api.upsolving.mockResolvedValue({ ...overview, rows: [] });
  api.save.mockResolvedValue({ ok: true });
  mount(<ProblemsPage />);
  await waitFor(() => expect(api.catalog).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Review Shared problem later" }));
  expect(await screen.findByText("In review")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  expect(api.catalog.mock.calls.filter(([input]) => input === undefined)).toHaveLength(2);
});

it("renders catalog rows while upsolving loads, then merges status and enables random", async () => {
  let finish!: (value: typeof overview) => void;
  const full = new Promise<typeof overview>((resolve) => {
    finish = resolve;
  });
  api.catalog.mockResolvedValue(catalog);
  api.upsolving.mockReturnValue(full);
  mount(<ProblemsPage />);
  expect(
    await screen.findByRole("link", { name: "A. Shared problem" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Random" })).toBeDisabled();
  expect(screen.getByRole("searchbox")).toBeEnabled();
  await waitFor(() => expect(api.upsolving).toHaveBeenCalledTimes(1));
  expect(api.preview).toHaveBeenCalledWith({ limit: 50 });
  await act(async () => finish(overview));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Random" })).toBeEnabled(),
  );
  expect(
    screen.getAllByRole("link", { name: "A. Shared problem" }),
  ).toHaveLength(1);
  expect(screen.getByText("Attempted")).toBeInTheDocument();
});

it("keeps the available problem source after the other fails and supports retry", async () => {
  api.catalog.mockRejectedValue(new Error("Catalog unavailable"));
  api.upsolving.mockResolvedValue(overview);
  mount(<ProblemsPage />);
  expect(
    await screen.findByRole("link", { name: "A. Shared problem" }),
  ).toBeInTheDocument();
  expect(await screen.findByRole("alert")).toHaveTextContent("Find Problems:");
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

it("starts no speculative requests on a flyby and reuses both warmed lists after sustained intent", async () => {
  const client = new QueryClient();
  const page = (child: ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  api.catalog.mockResolvedValue(catalog);
  api.upsolving.mockResolvedValue(overview);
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
    expect(api.upsolving).toHaveBeenCalledTimes(1);
    fireEvent.mouseEnter(screen.getByRole("link", { name: "Upsolving" }));
    await act(() => vi.advanceTimersByTimeAsync(500));
    rerender(page(<ProblemsPage />));
    expect(screen.getByRole("button", { name: "Random" })).toBeEnabled();
    expect(screen.getByText("Attempted")).toBeInTheDocument();
    expect(api.catalog).toHaveBeenCalledTimes(1);
    expect(api.upsolving).toHaveBeenCalledTimes(1);
    expect(api.preview).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("starts only previews on press and reuses them during immediate navigation", async () => {
  const client = new QueryClient();
  const page = (child: ReactNode) => <QueryClientProvider client={client}>{child}</QueryClientProvider>;
  api.catalog.mockResolvedValue(catalog);
  api.preview.mockResolvedValue({ rows: overview.rows });
  api.upsolving.mockResolvedValue(overview);
  const { rerender } = render(page(<HomePage />));
  const link = screen.getByRole("link", { name: "Find problems" });
  fireEvent.pointerDown(link, { button: 0 });
  expect(api.preview).toHaveBeenCalledWith({ limit: 50 });
  expect(api.catalog).toHaveBeenCalledWith({ limit: 50 });
  expect(api.upsolving).not.toHaveBeenCalled();
  rerender(page(<ProblemsPage />));
  await waitFor(() => expect(screen.getByRole("button", { name: "Random" })).toBeEnabled());
  expect(api.preview).toHaveBeenCalledTimes(1);
  expect(api.catalog).toHaveBeenCalledTimes(2);
  expect(api.upsolving).toHaveBeenCalledTimes(1);
});

it.each([false, true])("discards in-flight speculative data after sync (stale cache %s)", async (stale) => {
  let finish!: (data: typeof catalog) => void;
  const pending = new Promise<typeof catalog>((resolve) => { finish = resolve; });
  api.catalog.mockReturnValue(pending);
  api.upsolving.mockResolvedValue(overview);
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
    expect(client.getQueryData(queryKeys.findProblemsOverview)).toEqual(previous);
    expect(client.getQueryState(queryKeys.findProblemsOverview)?.isInvalidated).toBe(true);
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
