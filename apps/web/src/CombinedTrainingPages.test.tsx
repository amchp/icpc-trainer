import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import type { ReactNode } from "react";
import { saveCatalog } from "./problemCatalogStorage.js";
import type { CompleteSnapshot } from "./problemSnapshot.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { invalidateAfterJudgeSync, queryKeys } from "./queryKeys.js";
import { defaultProblemFilters, validateProblemSearch } from "./trainingFilters.js";
import { FindProblemsRoute } from "./FindProblemsRoute.js";
import { RevisitPage } from "./RevisitPage.js";
import { ProblemsPage } from "./ProblemsPage.js";
import { HomePage } from "./HomePage.js";
import { TrainingContestsPage } from "./TrainingContestsPage.js";

const api = vi.hoisted(() => ({
  revisits: vi.fn(), recordRevisit: vi.fn(),
  journal: vi.fn(),
  readEntry: vi.fn(),
  saveEntry: vi.fn(),
  firstSolves: vi.fn(),
  snapshot: vi.fn(),
  team: vi.fn(),
  privateList: vi.fn(),
  add: vi.fn(),
  edit: vi.fn(),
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
    privateProblems: { list: { query: api.privateList }, add: { mutate: api.add }, edit: { mutate: api.edit } },
    problemJournal: {
      revisits: { query: api.revisits }, recordRevisit: { mutate: api.recordRevisit },
      index: { query: api.journal }, read: { query: api.readEntry },
      save: { mutate: api.saveEntry }, firstSolves: { query: api.firstSolves }
    },
    leetcode: { reviews: { query: async () => [] }, imports: { query: async () => [] }, status: { query: async () => null } },
    findProblems: { team: { query: api.team }, leetcode: { query: async () => null }, snapshot: { query: api.snapshot }, overview: { query: api.catalog } },
    upsolving: {
      overview: { query: api.upsolving },
      problemPreview: { query: api.preview },
      contests: { query: api.simulated },
      setProblemStatus: { mutate: api.save },
    },
    contestFinder: { overview: { query: api.finder } },
  },
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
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
  api.privateList.mockResolvedValue([]);
  api.journal.mockResolvedValue([]);
  api.snapshot.mockResolvedValue(snapshot);
  api.preview.mockResolvedValue({ rows: [] });
});
afterEach(cleanup);

function mountProblemsUrl(href: string) {
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/find-problems",
    validateSearch: validateProblemSearch,
    component: FindProblemsRoute,
  });
  const history = createMemoryHistory({ initialEntries: [href] });
  const router = createRouter({ routeTree: root.addChildren([route]), history });
  mount(<RouterProvider router={router} />);
  return history;
}

it("restores Problems sorting from shared URLs, history and reloads while preserving filter and unrelated parameters", async () => {
  api.firstSolves.mockResolvedValue({});
  const history = mountProblemsUrl("/find-problems?tags=dp&extra=keep&sort=friendSolvedCount&direction=asc");
  const header = (name: string) => screen.findByRole("button", { name });
  await header("Friends, sorted ascending");
  fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
  fireEvent.click(await header("Rating, sorted ascending"));
  await header("Rating, sorted descending");
  expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({
    tags: "dp", extra: "keep", sort: "rating", direction: "desc",
  });
  act(() => history.back());
  await header("Rating, sorted ascending");
  act(() => history.forward());
  await header("Rating, sorted descending");

  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "missing" } });
  await screen.findByLabelText("0 problems");
  fireEvent.change(search, { target: { value: "" } });
  await header("Rating, sorted descending");
  fireEvent.click(screen.getByRole("button", { name: "Filter by contest participation" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Participated" }));
  await waitFor(() => expect(history.location.search).toContain("participation=participated"));
  fireEvent.click(screen.getByRole("button", { name: "Filter by status" }));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Completed" }));
  await waitFor(() => expect(history.location.search).toContain("solved"));
  await header("Rating, sorted descending");
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  await waitFor(() => expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({
    extra: "keep", sort: "rating", direction: "desc",
  }));
  cleanup();
  mountProblemsUrl(history.location.href);
  await header("Rating, sorted descending");
});

it("keeps the active Solved sort visible when reset excludes completed problems", async () => {
  api.firstSolves.mockResolvedValue({});
  const history = mountProblemsUrl("/find-problems?status=attempted,solved&sort=solvedAt&direction=desc");
  fireEvent.click(await screen.findByRole("button", { name: "Solved, sorted descending" }));
  await screen.findByRole("button", { name: "Solved, sorted ascending" });
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  await waitFor(() => expect(history.location.search).not.toContain("status="));
  expect(screen.getByRole("button", { name: "Solved, sorted ascending" })).toBeVisible();
  expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({ sort: "solvedAt", direction: "asc" });
});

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

it("requires a title and personal rating before saving and leaves the catalog cached", async () => {
  // jsdom lacks native dialog controls.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  const link = "https://leetcode.com/problems/two-sum/description/";
  const details = { title: "Two Sum", rating: 1200, link, tags: ["binary search", "dp"], contestName: "Weekly Contest 10", contest: "https://leetcode.com/contest/weekly-contest-10/" };
  api.snapshot.mockResolvedValue({ ...snapshot, catalog: { ...snapshot.catalog, tags: ["dp", "binary search", "hashing", "arrays"] } });
  api.catalog.mockResolvedValue(catalog);
  const row = { ...details, id: 52, completed: false, difficulty: null };
  api.add.mockResolvedValue(row);
  api.edit.mockResolvedValue({ ...row, rating: 1450, tags: ["arrays"], contest: null });
  const client = mount(<ProblemsPage />);
  await screen.findByText("Attempted");
  const original = client.getQueryData(queryKeys.problemSnapshot);
  const open = screen.getByRole("button", { name: "Add problem" });
  expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  fireEvent.click(open);
  const url = screen.getByRole("textbox", { name: "Problem link" });
  const title = screen.getByRole("textbox", { name: "Title" });
  const rating = screen.getByRole("textbox", { name: "My rating" });
  const submit = screen.getByRole("button", { name: "Save problem" });
  expect(url).toHaveFocus();
  for (const field of [url, title, rating]) {
    expect(field).toBeRequired();
    expect(field.closest("label")).toHaveTextContent("*");
  }
  for (const name of ["Contest name", "Contest link", "My tags"]) {
    const field = await screen.findByLabelText(name);
    expect(field).toBeVisible();
    expect(field).not.toBeRequired();
  }
  expect(submit).not.toHaveClass("bg-blue-500");
  fireEvent.change(url, { target: { value: "javascript:alert(1)" } });
  expect(submit).toBeDisabled();
  fireEvent.change(url, { target: { value: link } });
  expect(title).toHaveValue("");
  fireEvent.change(title, { target: { value: details.title } });
  expect(submit).toBeDisabled();
  for (const value of ["0", "-1", "1200.5", "high"]) {
    fireEvent.change(rating, { target: { value } });
    expect(submit).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("whole number");
  }
  fireEvent.change(rating, { target: { value: "1200" } });
  fireEvent.change(title, { target: { value: "  " } });
  expect(submit).toBeDisabled();
  fireEvent.change(title, { target: { value: details.title } });
  expect(submit).toBeEnabled();
  expect(submit).toHaveClass("bg-blue-500");
  fireEvent.change(screen.getByLabelText("Contest name"), { target: { value: details.contestName } });
  expect(submit).toBeEnabled();
  const contest = screen.getByLabelText("Contest link");
  expect(contest).toHaveAttribute("type", "url");
  fireEvent.change(contest, { target: { value: "javascript:alert(1)" } });
  expect(screen.getByRole("alert")).toHaveTextContent("link to a contest");
  expect(submit).toBeDisabled();
  fireEvent.change(contest, { target: { value: details.contest } });
  expect(submit).toBeEnabled();
  const tags = await screen.findByRole("combobox", { name: "My tags" });
  fireEvent.click(tags);
  expect(screen.getByRole("listbox")).toHaveAttribute("aria-multiselectable", "true");
  fireEvent.change(tags, { target: { value: "Bin" } });
  expect(screen.queryByRole("option", { name: "dp" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: "binary search" }));
  expect(screen.getByRole("option", { name: "binary search" })).toHaveAttribute("aria-selected", "true");
  fireEvent.change(tags, { target: { value: "DP" } });
  fireEvent.keyDown(tags, { key: "Enter" });
  expect(api.add).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Remove dp" })).toBeVisible();
  fireEvent.click(screen.getByRole("option", { name: "hashing" }));
  fireEvent.keyDown(tags, { key: "Escape" });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove hashing" }));
  fireEvent.click(submit);
  expect(await screen.findByRole("link", { name: "Two Sum" })).toHaveAttribute("href", link);
  expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  expect(api.add).toHaveBeenCalledWith(details);
  expect(screen.getByRole("link", { name: details.contestName })).toHaveAttribute("href", details.contest);
  fireEvent.click(open);
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("");
  expect(screen.getByRole("textbox", { name: "My rating" })).toHaveValue("");
  fireEvent.change(screen.getByRole("textbox", { name: "Problem link" }), { target: { value: "https://leetcode.com/problems/two-sum/" } });
  expect(screen.queryByLabelText("Source judge")).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("already in your list");
  expect(screen.getByRole("button", { name: "Save problem" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  fireEvent.click(open);
  expect(screen.getByRole("textbox", { name: "Problem link" })).toHaveValue("");
  expect(screen.queryByRole("button", { name: "Remove dp" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  fireEvent.click(open);
  // Native Escape dismissal fires a close event.
  fireEvent(screen.getByRole("dialog"), new Event("close"));
  expect(api.add).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Manage Two Sum" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
  expect(screen.queryByLabelText("Source judge")).not.toBeInTheDocument();
  const editRating = screen.getByRole("textbox", { name: "My rating" });
  expect(editRating).toHaveValue("1200");
  const editContest = screen.getByLabelText("Contest link");
  expect(editContest).toHaveValue(details.contest);
  expect(screen.getByLabelText("Contest name")).toHaveValue(details.contestName);
  fireEvent.change(editContest, { target: { value: "Practice" } });
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  fireEvent.change(editContest, { target: { value: "" } });
  fireEvent.change(editRating, { target: { value: "1450" } });
  fireEvent.click(screen.getByRole("button", { name: "Remove dp" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove binary search" }));
  const editTags = await screen.findByRole("combobox", { name: "My tags" });
  fireEvent.change(editTags, { target: { value: "arrays" } });
  fireEvent.click(screen.getByRole("option", { name: "arrays" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await screen.findByRole("button", { name: "Edit details" });
  expect(api.edit).toHaveBeenCalledWith({
    id: 52, title: "Two Sum", rating: 1450, tags: ["arrays"], contestName: details.contestName, contest: ""
  });
  expect(screen.getByRole("link", { name: "Two Sum" }).closest('[role="row"]')).toHaveTextContent("1,450");
  expect(screen.queryByRole("link", { name: details.contestName })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Two Sum" }).closest('[role="row"]')).toHaveTextContent(details.contestName);
  expect(api.snapshot).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(queryKeys.problemSnapshot)).toBe(original);
  expect(api.privateList).toHaveBeenCalledTimes(1);
});

it("keeps the journal off unfinished rows, including when completed rows are also visible", async () => {
  api.snapshot.mockResolvedValue(snapshot);
  api.firstSolves.mockResolvedValue({});
  mount(<ProblemsPage filters={{ ...defaultProblemFilters, statusFilters: ["attempted", "solved"] }} />);
  await screen.findByRole("link", { name: "A. Shared problem" });
  await screen.findByRole("button", { name: "Filter by journal" });
  expect(screen.queryByRole("button", { name: /journal entry/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Filter by journal" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "To classify" }));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("keeps private management and journal actions aligned for undated personal completions", async () => {
  api.privateList.mockResolvedValue([
    { id: 52, title: "Personal task", link: "#", rating: 950, tags: [], completed: true },
    { id: 53, title: "Unfinished", link: "#", rating: 1000, tags: [], completed: false }
  ]);
  api.firstSolves.mockResolvedValue({});
  mount(<ProblemsPage filters={{ ...defaultProblemFilters, statusFilters: ["upsolved", "solved"] }} />);
  const manage = await screen.findByRole("button", { name: "Manage Personal task" });
  const row = manage.closest('[role="row"]')!;
  expect(row).toContainElement(await screen.findByRole("button", { name: "Add journal entry for Personal task" }));
  expect(row.querySelectorAll('[role="cell"]')).toHaveLength(screen.getAllByRole("columnheader").length);
  expect(screen.queryByRole("button", { name: "Add journal entry for Unfinished" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Filter by journal" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "To classify" }));
  expect(screen.getByRole("link")).toHaveTextContent("Personal task");
});

function mockJournalDialog() {
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
}

it("logs a solve in place and returns to the same sorted, filtered problems", async () => {
  mockJournalDialog();
  api.snapshot.mockResolvedValue({
    ...snapshot,
    catalog: { ...snapshot.catalog, problems: [
      ...snapshot.catalog.problems, [8, 1, "100B", "Second problem", "#", []]
    ] },
    statistics: [[1200, 50], [1400, 30]],
    personal: { ...snapshot.personal, simulated: [], attempted: "Aw==", solved: "Aw==", friendCounts: [0, 0] }
  });
  const noon = new Date(2026, 11, 15, 12).getTime();
  api.firstSolves.mockResolvedValue({ 7: noon, 8: noon + 60_000 });
  api.readEntry.mockResolvedValue(null);
  api.journal.mockResolvedValueOnce([8]).mockResolvedValue([7, 8]);
  mount(<ProblemsPage filters={{ ...defaultProblemFilters, statusFilters: ["solved"] }} />);
  await screen.findByRole("button", { name: "Add journal entry for A. Shared problem" });
  const headers = screen.getAllByRole("columnheader");
  expect(headers.at(-2)).toHaveTextContent("Solved");
  expect(headers.at(-1)).toHaveTextContent("Actions");
  expect(screen.getAllByText("Dec 15, 2026")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Score, sorted descending" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Solved,/ }));
  expect(screen.getAllByRole("link")[0]).toHaveTextContent("Second problem");
  fireEvent.click(screen.getByRole("button", { name: /Solved, sorted descending/ }));
  expect(screen.getAllByRole("link")[0]).toHaveTextContent("Shared problem");
  fireEvent.click(screen.getByRole("button", { name: /Add journal entry/ }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Team" }));
  expect(screen.queryByText("Not sure yet")).not.toBeInTheDocument();
  const tags = await screen.findByRole("combobox", { name: "My tags" });
  fireEvent.change(tags, { target: { value: "DP" } });
  fireEvent.click(screen.getByRole("option", { name: "dp" }));
  fireEvent.change(tags, { target: { value: "intervals" } });
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
  fireEvent.keyDown(tags, { key: "Enter" });
  fireEvent.blur(tags);
  fireEvent.click(screen.getByRole("checkbox", { name: "Coding bug" }));
  fireEvent.click(screen.getByRole("button", { name: "Solo" }));
  expect(screen.getByRole("checkbox", { name: "Coding bug" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Team" }));
  expect(screen.queryByRole("checkbox", { name: "Handoff" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Smooth solve" }));
  expect(screen.getByRole("checkbox", { name: "Coding bug" })).not.toBeChecked();
  fireEvent.click(screen.getByText("Add a note (optional)"));
  const note = screen.getByRole("textbox", { name: "Add a note (optional)" });
  expect(note).toHaveValue("");
  fireEvent.change(note, { target: { value: "Read the sample twice." } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Read the editorial" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Misread" }));
  api.saveEntry.mockRejectedValueOnce(new Error("temporary")).mockResolvedValueOnce(undefined);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/Couldn’t save changes/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("button", { name: "Edit journal entry for A. Shared problem" });
  expect(api.saveEntry).toHaveBeenCalledWith({
    problemId: 7,
    entry: { context: "team", reasons: ["editorial", "misread"], tags: ["dp"], note: "Read the sample twice." }
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getAllByRole("link")[0]).toHaveTextContent("Shared problem");
  fireEvent.click(screen.getByRole("button", { name: "Filter by journal" }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "To classify" }));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(api.save).not.toHaveBeenCalled();
  expect(api.snapshot).toHaveBeenCalledTimes(1);
});

it("reviews missing entries in filtered table order, keeping skipped solves for later", async () => {
  mockJournalDialog();
  api.snapshot.mockResolvedValue({ ...snapshot, personal: { ...snapshot.personal, solved: "AQ==" } });
  api.firstSolves.mockResolvedValue({ 7: 2000 });
  api.privateList.mockResolvedValue([
    { id: 50, title: "Last", rating: 1400, completed: true },
    { id: 51, title: "First", rating: 950, completed: true },
    { id: 52, title: "Logged", rating: 1000, completed: true },
    { id: 53, title: "Outside filter", rating: 1700, completed: true },
    { id: 54, title: "Unfinished", rating: 1050, completed: false }
  ].map(row => ({ ...row, link: `https://example.com/problems/${row.id}`, tags: [] })));
  const logged = [52];
  api.journal.mockImplementation(async () => [...logged]);
  api.readEntry.mockResolvedValue(null);
  api.saveEntry.mockRejectedValueOnce(new Error("temporary"))
    .mockImplementation(async ({ problemId }) => { logged.push(problemId); });
  mount(<ProblemsPage filters={{ ...defaultProblemFilters, statusFilters: ["solved", "upsolved"], maxRating: 1500 }} />);
  const button = (name: string) => screen.getByRole("button", { name });
  const review = await screen.findByRole("button", { name: "Review solves (3)" });
  fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
  expect(button("Add problem").nextElementSibling).toBe(review);
  fireEvent.click(review);
  const dialog = await screen.findByRole("dialog", { name: "First" });
  const title = within(dialog).getByRole("link", { name: "First" });
  expect(title).toHaveAttribute("href", "https://example.com/problems/51");
  expect(title).toHaveAttribute("target", "_blank");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Misread" }));
  fireEvent.click(button("Save & next"));
  await screen.findByText(/Couldn’t save changes/);
  expect(screen.getByText("1 of 3")).toBeInTheDocument();
  fireEvent.click(button("Save & next"));
  await screen.findByRole("dialog", { name: "A. Shared problem" });
  expect(within(dialog).getByRole("link", { name: "A. Shared problem" })).toHaveAttribute("href", problem.problemLink);
  expect(await screen.findByRole("checkbox", { name: "Misread" })).not.toBeChecked();
  expect(button("Save & next")).toBeDisabled();
  fireEvent.click(button("Skip"));
  await screen.findByRole("dialog", { name: "Last" });
  fireEvent.click(await screen.findByRole("button", { name: "Smooth solve" }));
  fireEvent.click(button("Save & finish"));
  await screen.findByRole("button", { name: "Review solves (1)" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(logged).toEqual([52, 51, 50]);
  expect(button("Add journal entry for A. Shared problem")).toBeInTheDocument();
});

it("ranks hard solves and records reviews without loading private notes", async () => {
  mockJournalDialog();
  const now = Date.now();
  const problems = [1000, 1200, 1300, 1600, 1900].map((rating, i) =>
    [i, 1, `${i}A`, `Rated ${rating}`, problem.problemLink, []]);
  api.snapshot.mockResolvedValue({
    ...snapshot, catalog: { ...snapshot.catalog, problems },
    statistics: [1000, 1200, 1300, 1600, 1900].map(rating => [rating, 50]),
    personal: { ...snapshot.personal, attempted: "Hw==", solved: "Hw==", friendCounts: [0, 0, 0, 0, 0],
      practice: { runs: [], participants: {}, solves: {} } }
  });
  const entries = [2, 3, 4].map(id => ({ id, solvedAt: now - 90 * 86400000, editorial: true, recurring: false, state: null }));
  api.revisits.mockResolvedValueOnce(entries).mockResolvedValue(entries.map(entry => entry.id === 3
    ? { ...entry, state: { at: now, reviews: ["hint"] } } : entry));
  api.recordRevisit.mockResolvedValue({ at: now, reviews: ["hint"] });
  mount(<RevisitPage />);
  const score = await screen.findByRole("button", { name: /Explain revisit score 95 for A. Rated 1600/ });
  expect(screen.queryByText("A. Rated 1300")).not.toBeInTheDocument();
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Rated 1600");
  fireEvent.click(screen.getByRole("button", { name: /Score, sorted descending/ }));
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Rated 1900");
  fireEvent.click(screen.getByRole("button", { name: "Review · A. Rated 1600" }));
  const dialog = screen.getByRole("dialog", { name: "A. Rated 1600" });
  expect(within(dialog).getByRole("button", { name: "Save review" })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(score);
  expect(screen.getByRole("dialog")).toHaveTextContent("95 / 100");
  fireEvent.click(screen.getByRole("button", { name: "Review from memory" }));
  expect(screen.getByRole("link", { name: "A. Rated 1600" })).toHaveAttribute("href", problem.problemLink);
  expect(api.readEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "With a hint" }));
  fireEvent.click(screen.getByRole("button", { name: "Save review" }));
  await screen.findByRole("button", { name: "Undo" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(api.recordRevisit).toHaveBeenCalledWith({ problemId: 3, expectedAt: null, action: "hint" });
  fireEvent.click(screen.getByRole("button", { name: "Details · A. Rated 1600" }));
  const details = screen.getByRole("dialog", { name: "A. Rated 1600" });
  expect(details).toHaveTextContent("Review 1 · With a hint");
  expect(within(details).queryByRole("button", { name: "Save review" })).not.toBeInTheDocument();
});

it("filters the existing status by checked profiles without changing the search or fetching on each toggle", async () => {
  api.snapshot.mockResolvedValue({ ...snapshot, personal: { ...snapshot.personal, solved: "AQ==" } });
  const alice = { id: 1, handle: "alice", judge: "codeforces", submissions: [[7, null]] };
  const bob = { id: 2, handle: "bob", judge: "codeforces", submissions: [[7, 300]] };
  api.team.mockResolvedValue({ members: [alice, bob] });
  const client = mount(<ProblemsPage />);
  const picker = () => screen.getByRole("button", { name: "Filter by team member" });
  const status = () => screen.getByRole("button", { name: "Filter by status" });
  const check = (name: RegExp) => screen.getByRole("checkbox", { name });
  const problemLink = () => screen.queryByRole("link", { name: /Shared problem/ });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(problemLink()).toBeNull();
  expect(api.team).not.toHaveBeenCalled();
  fireEvent.click(picker());
  expect(await screen.findByRole("checkbox", { name: /alice/ })).toBeChecked();
  expect(check(/bob/)).toBeChecked();
  fireEvent.click(check(/bob/));
  expect(screen.getByText("Attempted")).toBeInTheDocument();
  expect(screen.queryByText("Team status")).toBeNull();
  expect(screen.queryByText("My status")).toBeNull();
  expect(screen.queryByRole("button", { name: "Review Shared problem later" })).toBeNull();
  fireEvent.click(check(/alice/));
  expect(screen.getByText("New")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(problemLink()).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(picker()).toHaveFocus();
  expect(picker()).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(picker());
  fireEvent.click(check(/bob/));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  const search = screen.getByRole("searchbox", { name: "Search problems" });
  fireEvent.change(search, { target: { value: "not-here" } });
  await waitFor(() => expect(problemLink()).toBeNull());
  fireEvent.change(search, { target: { value: "shared" } });
  expect(await screen.findByText("Attempted")).toBeInTheDocument();
  fireEvent.click(status());
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Completed" }));
  fireEvent.click(status());
  fireEvent.click(picker());
  expect(check(/bob/)).not.toBeChecked();
  fireEvent.click(check(/bob/));
  expect(screen.getByText("Completed")).toBeInTheDocument();
  fireEvent.click(check(/alice/));
  expect(screen.getByText("Completed")).toBeInTheDocument();
  expect(status()).toHaveTextContent("All statuses");
  expect(search).toHaveValue("shared");
  expect(api.team).toHaveBeenCalledTimes(1);
  expect(api.snapshot).toHaveBeenCalledTimes(1);
  expect(api.save).not.toHaveBeenCalled();
  api.team.mockResolvedValue({ members: [alice, { ...bob, submissions: [[7, null]] }] });
  api.snapshot.mockResolvedValue(snapshot);
  act(() => invalidateAfterJudgeSync(client));
  expect(await screen.findByText("Attempted")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
  fireEvent.click(picker());
  expect(check(/alice/)).toBeChecked();
  expect(check(/bob/)).toBeChecked();
  expect(status()).toHaveTextContent("Unsolved");
});
