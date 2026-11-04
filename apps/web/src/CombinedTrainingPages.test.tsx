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
import { ProblemsPage } from "./ProblemsPage.js";
import { TrainingContestsPage } from "./TrainingContestsPage.js";

const api = vi.hoisted(() => ({
  catalog: vi.fn(),
  upsolving: vi.fn(),
  finder: vi.fn(),
  save: vi.fn(),
  error: vi.fn(),
}));
vi.mock("./trpc.js", () => ({
  trpc: {
    findProblems: { overview: { query: api.catalog } },
    upsolving: {
      overview: { query: api.upsolving },
      setProblemStatus: { mutate: api.save },
    },
    contestFinder: { overview: { query: api.finder } },
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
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
const mount = (children: ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>,
  );
beforeEach(() => vi.resetAllMocks());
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
  expect(api.upsolving.mock.calls.length).toBeGreaterThan(2);
});

it("renders catalog rows while upsolving loads, then merges status and enables random", async () => {
  let finish!: (value: typeof overview) => void;
  const full = new Promise<typeof overview>((resolve) => {
    finish = resolve;
  });
  api.catalog.mockResolvedValue(catalog);
  api.upsolving.mockImplementation((input) =>
    input?.limit === 50 ? Promise.resolve({ ...overview, rows: [] }) : full,
  );
  mount(<ProblemsPage />);
  expect(
    await screen.findByRole("link", { name: "A. Shared problem" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Random" })).toBeDisabled();
  expect(screen.getByRole("searchbox")).toBeEnabled();
  await waitFor(() => expect(api.upsolving).toHaveBeenCalledTimes(2));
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
  api.upsolving.mockResolvedValue({
    ...overview,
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
