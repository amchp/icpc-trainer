import type {
  ContestFinderRow,
  FindProblemsOverview,
  UpsolvingContestRow,
  UpsolvingProblemRow,
} from "@icpc-trainer/api";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import * as judgeSources from "./JudgeSourceFilter.js";
import { useUrlTableFilters } from "./urlTableFilters.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compareTopics } from "./weakTopics.js";
import { practiceScore } from "./practiceScore.js";
import { ProblemsTable } from "./ProblemsTable.js";
import { defaultContestFilters, TrainingContestsTable } from "./TrainingContestsTable.js";
import * as trainingModel from "./combinedTrainingModel.js";
import { combineProblems } from "./combinedTrainingModel.js";
import {
  defaultProblemFilters,
  problemFilterUrlConfig,
  problemSortingUrlConfig,
  contestFilterUrlConfig,
  validateProblemSearch,
  validateContestSearch,
} from "./trainingFilters.js";

const catalog: FindProblemsOverview = {
  rows: [
    {
      problemJudgeId: "100A",
      problemName: "Warmup",
      contestName: "Practice",
      contestLink: "https://codeforces.com/contest/100",
      problemLink: "https://codeforces.com/contest/100/problem/A",
      rating: 800,
      solvePercentage: 90,
      friendSolvedCount: 0,
      tags: ["math"],
    },
    {
      problemJudgeId: "100B",
      problemName: "Shared problem",
      contestName: "Practice",
      contestLink: "https://codeforces.com/contest/100",
      problemLink: "https://codeforces.com/contest/100/problem/B",
      rating: 1400,
      solvePercentage: 50,
      friendSolvedCount: 2,
      tags: ["dp"],
    },
    {
      problemJudgeId: "100C",
      problemName: "Hard problem",
      contestName: "Practice",
      contestLink: "https://codeforces.com/contest/100",
      problemLink: "https://codeforces.com/contest/100/problem/C",
      rating: 3000,
      solvePercentage: 2,
      friendSolvedCount: 1,
      tags: ["graphs"],
    },
  ],
  tags: [
    { name: "dp", count: 1 },
    { name: "math", count: 1 },
    { name: "graphs", count: 1 },
  ],
  ratingRange: { min: 800, max: 3000 },
};
const upsolving: UpsolvingProblemRow[] = [
  { ...catalog.rows[1]!, judge: "codeforces", status: "attempted" },
  {
    problemJudgeId: "Q1",
    problemName: "Unrated QOJ",
    contestName: "QOJ Practice",
    problemLink: "https://qoj.ac/problem/1",
    judge: "qoj",
    rating: 0,
    solvePercentage: 5,
    friendSolvedCount: 0,
    status: "in_progress",
  },
  {
    problemJudgeId: "100D",
    problemName: "Completed problem",
    contestName: "Practice",
    problemLink: "https://codeforces.com/contest/100/problem/D",
    judge: "codeforces",
    rating: 1600,
    solvePercentage: 15,
    friendSolvedCount: 1,
    status: "solved",
    tags: ["dp"],
  },
];
const finder: ContestFinderRow[] = [
  {
    id: 1,
    judge: "codeforces",
    judgeId: "100",
    name: "Discover contest",
    durationSeconds: 7200,
    link: "https://codeforces.com/contest/100",
    participants: 100,
    stars: 2,
    friendCount: 1,
    handles: ["alice"],
  },
];
const simulated: UpsolvingContestRow[] = [
  {
    id: 2,
    judge: "qoj",
    judgeId: "200",
    name: "Profiles contest",
    durationSeconds: 9000,
    link: "https://qoj.ac/contest/200",
    problemCount: 10,
    solvedCount: 4,
    averageSolvePercentage: 40,
    updatedAt: "2026-10-01T00:00:00Z",
  },
];
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const applyRatingRange = (min: string, max: string): void => {
  for (const [name, value] of [["Min rating", min], ["Max rating", max]] as const) {
    const input = screen.getByRole("textbox", { name });
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: "Enter" });
  }
};
const contestScopeTrigger = () =>
  screen.getByRole("button", { name: "Filter by contest participation" });
const selectContestScope = (name: string): void => {
  fireEvent.click(contestScopeTrigger());
  fireEvent.click(screen.getByRole("menuitemradio", { name }));
};

describe("combined Problems", () => {
  it("keeps the catalog filter result when a private row is added", () => {
    const classify = vi.spyOn(judgeSources, "judgeSourceForLink");
    const snapshotRows = combineProblems(catalog.rows, upsolving);
    const props = { snapshotRows, upsolving };
    const { rerender } = render(<ProblemsTable {...props} />);
    expect(classify).toHaveBeenCalled();
    classify.mockClear();
    rerender(<ProblemsTable {...props} privateRows={[{
      id: 10, title: "Two Sum", link: "https://leetcode.com/problems/two-sum/",
      contest: null, contestName: null, rating: 1200, tags: ["arrays"], completed: false, difficulty: null
    }]} />);
    expect(screen.getByRole("link", { name: "Two Sum" })).toBeInTheDocument();
    expect(classify).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "arrays" } });
    expect(screen.getByRole("link", { name: "Two Sum" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "A. Warmup" })).not.toBeInTheDocument();
    applyRatingRange("1200", "1200");
    expect(screen.getByRole("link", { name: "Two Sum" })).toBeInTheDocument();
    applyRatingRange("1201", "");
    expect(screen.queryByRole("link", { name: "Two Sum" })).not.toBeInTheDocument();
    applyRatingRange("", "1199");
    expect(screen.queryByRole("link", { name: "Two Sum" })).not.toBeInTheDocument();
  });

  it("interleaves private and catalog problems in one grid and keeps unknown statistics last", () => {
    const privateRows = [1600, 900].map((rating, id) => ({
      id: id + 1, title: "Task " + rating, link: "https://cses.fi/problemset/task/" + id,
      rating, tags: [], contest: null, contestName: null, completed: false, difficulty: null
    }));
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} privateRows={privateRows} />);
    const table = within(screen.getByRole("table"));
    const order = () => table.getAllByRole("link").map(link => link.textContent);
    const qoj = table.getByRole("link", { name: /Unrated QOJ/ }).textContent;
    fireEvent.click(table.getByRole("button", { name: /Rating,/ }));
    const ascending = [qoj, "A. Warmup", "Task 900", "B. Shared problem", "Task 1600", "C. Hard problem"];
    expect(order()).toEqual(ascending);
    expect(table.getAllByRole("img", { name: "User Problems" })).toHaveLength(2);
    const userRow = within(table.getByRole("row", { name: /Task 900/ }));
    const cells = userRow.getAllByRole("cell");
    expect(cells).toHaveLength(table.getAllByRole("columnheader").length);
    expect(within(cells.at(-1)!).getByRole("button", { name: "Manage Task 900" })).toBeVisible();
    fireEvent.click(table.getByRole("button", { name: /Rating,/ }));
    expect(order()).toEqual(ascending.toReversed());
    fireEvent.click(table.getByRole("button", { name: /Solve %,/ }));
    expect(order().slice(-2)).toEqual(["Task 1600", "Task 900"]);
    fireEvent.click(table.getByRole("button", { name: /Friends,/ }));
    expect(order().slice(-2)).toEqual(["Task 1600", "Task 900"]);
    expect(privateRows[0]!.rating).toBe(1600);
  });

  it("filters private rows by judge regardless of the original site, including from the URL", () => {
    const privateRows = [{
      id: 25, title: "Custom task", link: "https://codeforces.com/gym/123456/problem/A",
      rating: 1100, tags: [], contest: null, contestName: "Legacy round", completed: false, difficulty: null
    }];
    const filters = problemFilterUrlConfig.fromSearch({ judges: "private" });
    expect(filters.judgeSourceFilters).toEqual(["private"]);
    expect(problemFilterUrlConfig.toSearch(filters).judges).toBe("private");
    expect(contestFilterUrlConfig.fromSearch({ judges: "private" }).judgeSourceFilters).not.toContain("private");
    const props = { catalog, upsolving, privateRows };
    const { rerender } = render(<ProblemsTable {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Filter by judge" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "User Problems" }));
    expect(screen.queryByRole("link", { name: "Custom task" })).toBeNull();
    expect(screen.getByRole("link", { name: "A. Warmup" })).toBeVisible();
    rerender(<ProblemsTable {...props} filters={filters} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Custom task" })).toBeVisible();
    expect(screen.getByText(/Legacy round/)).toBeVisible();
    rerender(<ProblemsTable {...props} filters={{ ...filters, searchQuery: "legacy" }} />);
    expect(screen.getByRole("link", { name: "Custom task" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
    expect(screen.getByRole("link", { name: "Custom task" })).toBeVisible();
  });

  it("positions private problems at the edges and on ties without scanning the catalog", () => {
    const [sample] = combineProblems(catalog.rows, []);
    let reads = 0;
    const shared = Array.from({ length: 8000 }, (_, i) => ({
      ...sample!, get rating() { reads++; return i + 800; }
    }));
    const privateRows = [9000, 950, 950, 500].map((rating, id) => ({ id, rating }));
    const mixed = trainingModel.interleaveProblems(shared, privateRows, { id: "rating", desc: false });
    expect(mixed.length).toBe(8004);
    expect(mixed.at(0)).toBe(privateRows[3]);
    expect(mixed.at(150)).toBe(shared[149]);
    expect(mixed.at(151)).toBe(privateRows[1]);
    expect(mixed.at(152)).toBe(privateRows[2]);
    expect(mixed.at(153)).toBe(shared[150]);
    expect(mixed.at(8003)).toBe(privateRows[0]);
    expect(reads).toBeLessThan(100);
  });

  it("builds interactive rows only for the grid window, including after sorting", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Chrome");
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(62);
    const getId = vi.spyOn(trainingModel, "problemKey");
    const rows = Array.from({ length: 8000 }, (_, i) => ({
      ...catalog.rows[0]!, problemJudgeId: `${i}A`, problemName: `Item ${i}`, rating: 800 + i,
    }));
    render(<ProblemsTable catalog={{ ...catalog, rows }} upsolving={[]} />);
    expect(screen.getByRole("link", { name: "A. Item 0" })).toBeInTheDocument();
    expect(getId).toHaveBeenCalled();
    expect(getId.mock.calls.length).toBeLessThan(250);
    fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
    getId.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Rating, sorted ascending" }));
    expect(screen.getByRole("link", { name: "A. Item 7999" })).toBeInTheDocument();
    expect(getId).toHaveBeenCalled();
    expect(getId.mock.calls.length).toBeLessThan(250);
  });

  it("sorts across the full result set by rating, solve percentage and friends with stable ties", () => {
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    const order = () => screen.getAllByRole("link").map((link) => link.textContent);
    const sort = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const [warmup, shared, hard] = ["A. Warmup", "B. Shared problem", "C. Hard problem"];
    const qoj = screen.getByRole("link", { name: /Unrated QOJ/ }).textContent;
    sort(/Rating,/);
    expect(order()).toEqual([qoj, warmup, shared, hard]);
    sort(/Friends,/);
    expect(order()).toEqual([shared, hard, warmup, qoj]);
    sort(/Friends,/);
    expect(order()).toEqual([warmup, qoj, hard, shared]);
    sort(/Solve %,/);
    expect(order()).toEqual([warmup, shared, qoj, hard]);
    sort(/Rating,/);
    expect(order()).toEqual([qoj, warmup, shared, hard]);
  });

  it("defaults to highest practice score and keeps unrated problems last in both directions", () => {
    const level = { rating: 1300, seed: 1300, contests: 2, source: "contests" } as const;
    const rows = combineProblems(catalog.rows, upsolving).map(row => ({
      ...row, ...(row.rating > 0 && { practice: practiceScore(row.rating, level, 4, 2) })
    }));
    render(<ProblemsTable snapshotRows={rows} upsolving={[]} />);
    const order = () => screen.getAllByRole("link").map(link => link.textContent);
    const unrated = expect.stringContaining("Unrated QOJ");
    expect(order()).toEqual(["B. Shared problem", "A. Warmup", "C. Hard problem", unrated]);
    expect(screen.getByRole("button", { name: "Explain score 115 for B. Shared problem" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Score, sorted descending" }));
    expect(order()).toEqual(["C. Hard problem", "A. Warmup", "B. Shared problem", unrated]);
  });

  it("opens Participated topic practice in ascending rating order up to the cap, including retries", () => {
    const level = { rating: 1500, seed: 1500, contests: 0, source: "solves" } as const;
    const base = combineProblems(catalog.rows, upsolving).find(row => row.rating === 1400)!;
    const rows = [1400, 800, 1600, 1700, 1200].map((rating, id) => ({
      ...base, id, contestId: rating === 1700 ? 0 : id, problemJudgeId: String(id), rating, displayProblemName: "Pick " + rating,
      inUpsolving: rating !== 1200, hasSubmission: rating === 1400,
      status: rating === 1400 ? "attempted" as const : "upsolved" as const, practice: practiceScore(rating, level)
    }));
    const search = { ...validateProblemSearch(compareTopics(rows).results[0]!.search) };
    const filters = problemFilterUrlConfig.fromSearch(search);
    expect(filters.minRating).toBeUndefined();
    expect(filters.maxRating).toBe(1600);
    const sorting = problemSortingUrlConfig.fromSearch(search);
    render(<ProblemsTable snapshotRows={rows} filters={filters} sorting={sorting} upsolving={[]} />);
    const order = () => screen.getAllByRole("link").map(link => link.textContent);
    expect(order()).toEqual(["Pick 800", "Pick 1400", "Pick 1600"]);
    expect(screen.getByRole("button", { name: "Rating, sorted ascending" })).toBeVisible();
  });

  it("defaults Participated to highest Score, honors manual sorting and explains timed solves", async () => {
    const level = { rating: 1530, seed: 1530, contests: 1, source: "contests" } as const;
    const rows = combineProblems([], [
      upsolving[1]!,
      ...[["F", "Signal Towers", 1600], ["E", "River Crossings", 1700]].map(([letter, name, rating]) => ({
        ...upsolving[0]!, problemJudgeId: "100" + letter, problemName: String(name), rating: Number(rating)
      }))
    ]).map(row => ({
      ...row, practice: row.rating ? practiceScore(row.rating, level, 0, 0,
        { total: 4, timed: row.rating === 1700 ? 14 : 6, teams: 24 }) : undefined
    }));
    render(<ProblemsTable snapshotRows={rows} upsolving={[]} />);
    selectContestScope("Participated");
    const order = () => screen.getAllByRole("link").map(link => link.textContent);
    expect(screen.getByRole("button", { name: "Score, sorted descending" })).toBeVisible();
    expect(order()).toEqual(["E. River Crossings", "F. Signal Towers", expect.stringContaining("Unrated QOJ")]);
    fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
    expect(order()[0]).toContain("Unrated QOJ");
    selectContestScope("All");
    expect(screen.getByRole("button", { name: "Rating, sorted ascending" })).toBeVisible();
    selectContestScope("Participated");
    expect(order()[0]).toContain("Unrated QOJ");
    expect(screen.getByRole("button", { name: "Rating, sorted ascending" })).toBeVisible();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    try {
      fireEvent.click(screen.getByRole("button", { name: /Explain score 106 for E/ }));
      expect(await screen.findByRole("dialog")).toHaveTextContent("10 Upsolving bonus");
      expect(screen.getByRole("dialog")).toHaveTextContent("20 × 14 / (24 + 4)");
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    }
  });

  it("has no preset menu, no tags column, and filters by contest participation", () => {
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    expect(screen.queryByRole("button", { name: "Quick filters" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Tags" })).not.toBeInTheDocument();
    expect(contestScopeTrigger()).toHaveTextContent("All");
    expect(screen.getByLabelText("4 problems")).toBeInTheDocument();
    fireEvent.keyDown(contestScopeTrigger(), { key: "ArrowDown" });
    const menu = screen.getByRole("menu", { name: "Contest participation options" });
    expect(within(menu).getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([
      "All", "Participated", "Not participated",
    ]);
    expect(within(menu).getByRole("menuitemradio", { name: "All" })).toHaveFocus();
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Participated" }));
    expect(contestScopeTrigger()).toHaveTextContent("Participated");
    expect(contestScopeTrigger()).toHaveFocus();
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "A. Warmup" })).not.toBeInTheDocument();
    selectContestScope("Not participated");
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "A. Warmup" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "B. Shared problem" })).not.toBeInTheDocument();
    selectContestScope("All");
    expect(screen.getByLabelText("4 problems")).toBeInTheDocument();
  });
  it("lets rating bounds stay empty or partially typed until Enter or blur", () => {
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    applyRatingRange("800", "2400");
    const min = screen.getByRole("textbox", { name: "Min rating" });
    const max = screen.getByRole("textbox", { name: "Max rating" });
    expect(min).toHaveAttribute("inputmode", "numeric");
    fireEvent.change(max, { target: { value: "" } });
    expect(max).toHaveValue("");
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    fireEvent.blur(max);
    expect(max).toHaveValue("");
    expect(screen.getByLabelText("3 problems")).toBeInTheDocument();
    for (const value of ["3", "30", "300", "3000"]) {
      fireEvent.change(max, { target: { value } });
      expect(max).toHaveValue(value);
      expect(screen.getByLabelText("3 problems")).toBeInTheDocument();
    }
    fireEvent.keyDown(max, { key: "Enter" });
    expect(max).toHaveValue("3000");
    fireEvent.click(screen.getByRole("button", { name: "Clear Min rating" }));
    expect(min).toHaveValue("");
    expect(min).toHaveFocus();
    fireEvent.change(min, { target: { value: "0" } });
    fireEvent.blur(min);
    expect(min).toHaveValue("0");
    fireEvent.change(max, { target: { value: "1200" } });
    fireEvent.keyDown(max, { key: "Enter" });
    // Warmup (800) and the unrated QOJ problem (0).
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
  });
  it("validates rating drafts and clears them on reset even before an edit is applied", () => {
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    const min = screen.getByRole("textbox", { name: "Min rating" });
    fireEvent.change(min, { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(min).toHaveValue("");
    applyRatingRange("800", "2400");
    expect(min).toHaveValue("800");
    fireEvent.change(min, { target: { value: "2e3" } });
    fireEvent.blur(min);
    expect(min).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number");
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    fireEvent.keyDown(min, { key: "Escape" });
    expect(min).toHaveValue("800");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.change(min, { target: { value: "-1" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(min).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByRole("button", { name: "Clear Min rating" }));
    expect(min).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("filters once on search-only navigation with active tags, judges and statuses", async () => {
    const root = createRootRoute({ component: Outlet });
    const route = createRoute({
      getParentRoute: () => root,
      path: "/problems",
      validateSearch: validateProblemSearch,
      component: function TableRoute() {
        const [filters, onFiltersChange] = useUrlTableFilters(problemFilterUrlConfig);
        return <ProblemsTable catalog={catalog} upsolving={upsolving} filters={filters} onFiltersChange={onFiltersChange} />;
      },
    });
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ["/problems?judges=codeforces-contest&tags=dp&status=attempted"] }),
    });
    const classify = vi.spyOn(judgeSources, "judgeSourceForLink");
    try {
      render(<RouterProvider router={router} />);
      expect(await screen.findByLabelText("1 problem")).toBeInTheDocument();
      classify.mockClear();
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
      expect(await screen.findByLabelText("0 problems")).toBeInTheDocument();
      expect(router.state.location.search).toMatchObject({ q: "missing", tags: "dp", status: "attempted" });
      expect(classify).toHaveBeenCalledTimes(5);
    } finally {
      classify.mockRestore();
    }
  });

  it("deduplicates overlap, preserves tags and manual status, and separates judge IDs", () => {
    const rows = combineProblems(catalog.rows, [
      ...upsolving,
      { ...upsolving[0]!, judge: "qoj" },
    ]);
    expect(rows).toHaveLength(6);
    expect(
      rows.find(
        (row) => row.judge === "codeforces" && row.problemJudgeId === "100B",
      ),
    ).toMatchObject({
      status: "attempted",
      tags: ["dp"],
      inCatalog: true,
      inUpsolving: true,
    });
  });
  it("combines filters and resets them to the defaults", () => {
    render(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    expect(screen.getByLabelText("4 problems")).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "B. Shared problem" }),
    ).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "QOJ" },
    });
    expect(screen.getByLabelText("1 problem")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByLabelText("4 problems")).toBeInTheDocument();
    applyRatingRange("800", "2400");
    expect(screen.getByRole("textbox", { name: "Min rating" })).toHaveValue(
      "800",
    );
    expect(screen.getByRole("textbox", { name: "Max rating" })).toHaveValue(
      "2400",
    );
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Dynamic Programming" }));
    expect(screen.getByLabelText("1 problem")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    selectContestScope("Participated");
    expect(screen.getByRole("textbox", { name: "Min rating" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Max rating" })).toHaveValue("");
    expect(screen.getByLabelText("2 problems")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Unrated QOJ/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "D. Completed problem" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Filter by status" }));
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Completed" }),
    );
    expect(
      screen.getByRole("link", { name: "D. Completed problem" }),
    ).toBeInTheDocument();
  });
  it("exposes manual status actions for catalog and upsolving rows", () => {
    const onStatusChange = vi.fn();
    render(
      <ProblemsTable
        catalog={catalog}
        upsolving={upsolving}
        onStatusChange={onStatusChange}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Review Warmup later" }),
    );
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ problemJudgeId: "100A", judge: "codeforces" }),
      "review_later",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Review Shared problem later" }),
    );
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.objectContaining({ problemJudgeId: "100B" }),
      "review_later",
    );
  });
  it("keeps filters usable and random disabled while loading, then selects from matching rows", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const view = render(
      <ProblemsTable catalog={catalog} upsolving={upsolving} partial />,
    );
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Hard problem" },
    });
    expect(screen.getByLabelText("1 problem")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Random" })).toBeDisabled();
    view.rerender(<ProblemsTable catalog={catalog} upsolving={upsolving} />);
    fireEvent.click(screen.getByRole("button", { name: "Random" }));
    expect(open).toHaveBeenCalledWith(
      catalog.rows[2]!.problemLink,
      "_blank",
      "noreferrer",
    );
  });
});
async function renderContestTable(table: React.JSX.Element) {
  const root = createRootRoute({ component: () => table });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  await router.load();
  render(<RouterProvider router={router} />);
}

describe("combined Contests", () => {
  it("combines discovery and history and filters by contest participation", async () => {
    await renderContestTable(<TrainingContestsTable finder={finder} simulated={simulated} />);
    expect(screen.getByLabelText("2 contests")).toBeInTheDocument();
    expect(screen.getByText("4 / 10")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "alice" },
    });
    expect(screen.getByLabelText("1 contest")).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Contest view" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quick filters" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    selectContestScope("Not participated");
    expect(screen.getByRole("link", { name: "Discover contest" })).toHaveAttribute("href", finder[0]!.link);
    expect(screen.queryByRole("columnheader", { name: "Actions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open history/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Profiles contest" })).not.toBeInTheDocument();
    selectContestScope("Participated");
    const title = screen.getByRole("link", { name: "Profiles contest" });
    expect(title).toHaveAttribute("href", "https://qoj.ac/contest/200");
    expect(title).toHaveAttribute("target", "_blank");
    expect(screen.getAllByRole("columnheader").at(-1)).toHaveTextContent("Actions");
    const history = screen.getByRole("link", { name: "Open history for Profiles contest" });
    expect(history).toHaveAttribute("href", "/contests/qoj/200");
    expect(history).toHaveAttribute("title", "Open history for Profiles contest");
    expect(history).toHaveTextContent(/^$/);
    expect(history.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(history.closest('[role="cell"]')?.nextElementSibling).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Discover contest" }),
    ).not.toBeInTheDocument();
  });
  it("applies inclusive duration limits to discovery and history, hiding unknown lengths only with a limit", async () => {
    const unknown = { ...finder[0]!, id: 3, judgeId: "300", name: "Unknown length", durationSeconds: null };
    await renderContestTable(<TrainingContestsTable finder={[...finder, unknown]} simulated={simulated} />);
    const limit = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Filter by duration" }));
      fireEvent.click(screen.getByRole("menuitemradio", { name }));
    };
    expect(screen.getByText("2h 30m")).toBeInTheDocument();
    limit("Up to 2h");
    expect(screen.getByLabelText("1 contest")).toBeInTheDocument();
    expect(screen.getByText("Discover contest")).toBeInTheDocument();
    limit("Up to 3h");
    expect(screen.getByLabelText("2 contests")).toBeInTheDocument();
    selectContestScope("Participated");
    expect(screen.getByLabelText("1 contest")).toBeInTheDocument();
    expect(screen.getByText("Profiles contest")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(screen.getByLabelText("3 contests")).toBeInTheDocument();
  });
  it("deduplicates overlap and gives simulation progress precedence", async () => {
    await renderContestTable(
      <TrainingContestsTable
        finder={finder}
        simulated={[
          {
            ...simulated[0]!,
            judge: "codeforces",
            judgeId: "100",
            name: "Discover contest",
          },
        ]}
      />,
    );
    expect(screen.getByLabelText("1 contest")).toBeInTheDocument();
    const row = screen
      .getByRole("link", { name: "Discover contest" })
      .closest('[role="row"]')! as HTMLElement;
    expect(within(row).getByText("Simulated")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open history for Discover contest" }))
      .toHaveAttribute("href", "/contests/codeforces/100");
    expect(within(row).getByText("alice")).toBeInTheDocument();
  });
});
describe("combined filter URLs", () => {
  it("round trips each sortable Problems column in both directions", () => {
    for (const id of ["rating", "score", "solvePercentage", "friendSolvedCount", "solvedAt"]) {
      for (const desc of [true, false]) {
        const sorting = [{ id, desc }];
        const search = validateProblemSearch(problemSortingUrlConfig.toSearch(sorting));
        expect(search).toMatchObject({ sort: id, direction: desc ? "desc" : "asc" });
        expect(problemSortingUrlConfig.fromSearch({ ...search })).toEqual(sorting);
      }
    }
  });

  it("uses highest Score for missing or invalid sort pairs regardless of participation and status", () => {
    for (const params of [
      {}, { participation: "participated" }, { participation: "not-participated" }, { status: "solved" },
      { sort: "rating" }, { direction: "asc" }, { sort: "rating", direction: "invalid" },
      { sort: "actions", direction: "asc" }, { sort: ["rating"], direction: "asc" },
    ]) {
      const search = validateProblemSearch(params);
      expect(search.sort).toBeUndefined();
      expect(search.direction).toBeUndefined();
      expect(problemSortingUrlConfig.fromSearch({ ...search })).toEqual([{ id: "score", desc: true }]);
    }
  });

  it("migrates old Weak topics links without overriding a newer explicit sort", () => {
    const legacy = { defaultSort: "rating-asc", participation: "participated" };
    expect(validateProblemSearch(legacy)).toMatchObject({ sort: "rating", direction: "asc", defaultSort: undefined });
    expect(validateProblemSearch({ ...legacy, sort: "score", direction: "desc" }))
      .toMatchObject({ sort: "score", direction: "desc", defaultSort: undefined });
  });

  it("round trips participation, custom filters, and cleared selections without a problem view", () => {
    for (const preset of [
      defaultProblemFilters,
      { ...defaultProblemFilters, participation: "participated" as const },
      { ...defaultProblemFilters, participation: "not-participated" as const },
    ])
      expect(
        problemFilterUrlConfig.fromSearch(
          problemFilterUrlConfig.toSearch(preset),
        ),
      ).toEqual(preset);
    const filters = {
      ...defaultProblemFilters,
      participation: "participated" as const,
      searchQuery: "regional",
      minRating: 0,
      maxRating: 1800,
      selectedTags: ["dp", "math"],
      judgeSourceFilters: [] as const,
      statusFilters: [] as const,
    };
    expect(
      problemFilterUrlConfig.fromSearch({
        ...validateProblemSearch(problemFilterUrlConfig.toSearch(filters)),
      }),
    ).toEqual(filters);
    expect(
      problemFilterUrlConfig.fromSearch({
        minRating: -2,
        maxRating: "bad",
        participation: "bad",
      }),
    ).toMatchObject({
      minRating: undefined,
      maxRating: undefined,
      participation: "all",
    });
    expect(
      contestFilterUrlConfig.fromSearch({
        q: "alice",
        participation: "participated",
        judges: "qoj",
      }),
    ).toEqual({
      searchQuery: "alice",
      participation: "participated",
      judgeSourceFilters: ["qoj"],
    });
  });

  it("translates old problem view links into participation filters and clears them on reset", () => {
    expect(validateProblemSearch({ view: "upsolving", q: "regional" })).toMatchObject({ participation: "participated", q: "regional" });
    expect(validateProblemSearch({ view: "unparticipated" })).toMatchObject({ participation: "not-participated" });
    expect(validateProblemSearch({ view: "upsolving" })).not.toHaveProperty("view");
    expect(problemFilterUrlConfig.fromSearch({ view: "upsolving" }).participation).toBe("participated");
    const reset = { view: "upsolving", ...problemFilterUrlConfig.toSearch(defaultProblemFilters) };
    expect(problemFilterUrlConfig.fromSearch(reset).participation).toBe("all");
    expect(problemFilterUrlConfig.toSearch({ ...defaultProblemFilters, participation: "not-participated" })).toMatchObject({ participation: "not-participated", view: undefined });
  });

  it("round trips contest participation and migrates old contest view links without losing other filters", () => {
    for (const participation of ["all", "participated", "not-participated"] as const) {
      const filters = { ...defaultContestFilters, participation, duration: "3h" as const, searchQuery: "alice", judgeSourceFilters: ["qoj"] as const };
      expect(contestFilterUrlConfig.fromSearch({ ...validateContestSearch(contestFilterUrlConfig.toSearch(filters)) })).toEqual(filters);
    }
    expect(validateContestSearch({ view: "unsimulated", q: "alice", judges: "qoj" })).toMatchObject({ participation: "not-participated", q: "alice", judges: "qoj" });
    expect(validateContestSearch({ view: "simulated" })).toMatchObject({ participation: "participated" });
    expect(validateContestSearch({ view: "unsimulated" })).not.toHaveProperty("view");
    expect(contestFilterUrlConfig.fromSearch({ view: "simulated" }).participation).toBe("participated");
    expect(contestFilterUrlConfig.fromSearch({ participation: "invalid" }).participation).toBe("all");
    const reset = { view: "unsimulated", ...contestFilterUrlConfig.toSearch(defaultContestFilters) };
    expect(contestFilterUrlConfig.fromSearch(reset).participation).toBe("all");
  });
});
