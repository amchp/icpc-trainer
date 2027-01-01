import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { i18n } from "./i18n/i18n.js";
import { ProblemsPage } from "./ProblemsPage.js";
import { LeetcodeProgressImport } from "./LeetcodeProgressImport.js";
import { LeetcodeConnection } from "./LeetcodeConnection.js";
import { useLeetcodeSync } from "./useLeetcode.js";
import { problemFilterUrlConfig, validateProblemSearch } from "./trainingFilters.js";

const api = vi.hoisted(() => ({ reviews: vi.fn(), setStatus: vi.fn(), imports: vi.fn(), confirm: vi.fn(), importSolved: vi.fn(), progress: vi.fn(), sync: vi.fn(), connect: vi.fn(), list: vi.fn(), catalog: vi.fn(), add: vi.fn(), complete: vi.fn() }));
vi.mock("./trpc.js", () => ({ trpc: {
  leetcode: { reviews: { query: api.reviews }, setProblemStatus: { mutate: api.setStatus }, imports: { query: api.imports }, confirmSolves: { mutate: api.confirm }, importSolved: { mutate: api.importSolved }, status: { query: api.progress }, sync: { mutate: api.sync }, connect: { mutate: api.connect } },
  problemJournal: { index: { query: async () => [] }, firstSolves: { query: async () => ({}) } },
  privateProblems: { list: { query: api.list }, add: { mutate: api.add }, complete: { mutate: api.complete } },
  findProblems: { leetcode: { query: api.catalog } }
} }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  Link: ({ children, to, search }: { children: ReactNode; to: string; search?: Record<string, string> }) =>
    <a href={search ? to + "?" + new URLSearchParams(search) : to}>{children}</a>
}));

vi.mock("./ConnectedJudgesContext.js", () => ({ useConnectedJudges: () => ({ status: "ready", hasConnectedJudge: true }) }));
vi.mock("./Toaster.js", () => ({ useToaster: () => ({ error: vi.fn() }) }));
vi.mock("./useProblemSnapshot.js", () => ({ useProblemSnapshot: () => ({
  query: {}, mutation: {}, catalog: { tags: [], rows: [{
    problemJudgeId: "10A", problemName: "Other", contestName: "Codeforces", rating: 1000, tags: ["math", "dp"],
    problemLink: "https://codeforces.com/contest/10/problem/A", friendSolvedCount: 0, solvePercentage: 30
  }] }
}) }));

const catalog = {
  checkedAt: 12345678,
  entries: [
    { id: 3, name: "Pairs", slug: "pairs", rating: 1200 },
    { id: 2, name: "Trees", slug: "trees", rating: 800 },
    { id: 1, name: "Ordering", slug: "ordering", rating: null },
  ]
};
function Connection() {
  return <LeetcodeConnection onChangeProvider={vi.fn()} tutorialUrl="/connect-judges/leetcode/tutorial" />;
}
function mount(search = {}) {
  const initial = validateProblemSearch({ status: "all", ...search });
  function Page() {
    const [filters, change] = useState(problemFilterUrlConfig.fromSearch({ ...initial }));
    return <ProblemsPage filters={filters} onFiltersChange={change} />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
}
beforeEach(() => {
  vi.resetAllMocks();
  api.catalog.mockResolvedValue(catalog);
  api.list.mockResolvedValue([]);
  api.reviews.mockResolvedValue([]);
  api.imports.mockResolvedValue([]);
  api.progress.mockResolvedValue(null);
});
afterEach(cleanup);

it("keeps the missing solves link available after review", async () => {
  api.progress.mockResolvedValue({ username: "example", solves: [], reviewed: true, checkedAt: 1 });
  render(<QueryClientProvider client={new QueryClient()}><Connection /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Fix missing solves" }))
    .toHaveAttribute("href", "/connect-judges/leetcode/import-solves");
  expect(screen.queryByRole("textbox", { name: "Paste solved problems from LeetCode" })).toBeNull();
  expect(api.importSolved).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
});

it("finishes a reopened review without confirming the same solves again", async () => {
  api.progress.mockResolvedValue({ username: "example", solves: [], reviewed: true, checkedAt: 1 });
  render(<QueryClientProvider client={new QueryClient()}><Connection /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Review solves" }));
  fireEvent.click(screen.getByRole("button", { name: "Looks good, finish setup" }));
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/find-problems" });
  expect(api.confirm).not.toHaveBeenCalled();
});

it("keeps the judge identity, title and rating even with an older private copy", async () => {
  api.list.mockResolvedValue([{ id: 12, link: "https://leetcode.com/contest/week/problems/pairs/", title: "My old copy", rating: 1350, completed: false }]);
  api.progress.mockResolvedValue({ solves: [{ id: 3, slug: "pairs" }] });
  mount({ judges: "leetcode", status: "solved" });
  expect(await screen.findByRole("link", { name: "Pairs" })).toHaveAttribute("href", "https://leetcode.com/problems/pairs/");
  const judge = screen.getByRole("img", { name: "LeetCode" });
  expect(judge.querySelector("svg")).toBeVisible();
  expect(judge).not.toHaveTextContent("LC");
  expect(screen.getByRole("button", { name: "Review Pairs later" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Mark Pairs as In Progress" })).toBeDisabled();
  expect(screen.getByTitle("CLIST rating · 1200")).toBeVisible();
  expect(screen.queryByText("My old copy")).toBeNull();
  expect(screen.getAllByText("Pairs")).toHaveLength(1);
  expect(screen.queryByText("Trees")).toBeNull();
  expect(screen.queryByRole("link", { name: "CLIST" })).toBeNull();
});

it("displays and sorts CLIST contest solves across judges, keeping missing data last", async () => {
  api.catalog.mockResolvedValue({ ...catalog, entries: [
    { ...catalog.entries[0], contestStats: { accepted: 2, total: 3 } },
    { ...catalog.entries[1], contestStats: { accepted: 0, total: 100 } },
    { ...catalog.entries[2], contestStats: null }
  ] });
  api.imports.mockResolvedValue([{ slug: "pairs", fallbackRating: 1200 }]);
  api.progress.mockResolvedValue({ solves: [{ id: 2, slug: "trees" }] });
  mount();
  const cell = await screen.findByTitle("2 of 3 contest participants solved this problem (CLIST).");
  expect(cell).toHaveTextContent("66.7%");
  expect(screen.getByTitle(/^0 of 100 contest/)).toHaveTextContent("0%");
  expect(screen.getByTitle(/CLIST has no contest/)).toHaveTextContent("—");
  const table = within(screen.getByRole("table"));
  const order = () => table.getAllByRole("link").map(link => link.textContent);
  fireEvent.click(table.getByRole("button", { name: /Solve %,/ }));
  expect(order()).toEqual(["Pairs", expect.stringContaining("Other"), "Trees", "Ordering"]);
  fireEvent.click(table.getByRole("button", { name: /Solve %,/ }));
  expect(order()).toEqual(["Trees", expect.stringContaining("Other"), "Pairs", "Ordering"]);
});

it("explains the contest denominator on the Spanish LeetCode page", async () => {
  await i18n.changeLanguage("es");
  try {
    api.catalog.mockResolvedValue({ ...catalog, entries: [
      { ...catalog.entries[0], contestStats: { accepted: 9, total: 12 } },
      catalog.entries[1]
    ] });
    mount({ judges: "leetcode" });
    const cell = await screen.findByTitle(/9 de 12 participantes del concurso/);
    expect(cell).toHaveTextContent(/75\s*%/);
    expect(screen.getByTitle(/CLIST no tiene datos/)).toHaveTextContent("—");
    expect(screen.getByRole("button", { name: /% resuelto/ })).toBeVisible();
  } finally {
    await i18n.changeLanguage("en");
  }
});

it("searches and combines LeetCode topics and restores untagged problems on clear", async () => {
  api.catalog.mockResolvedValue({ ...catalog, entries: [
    { id: 4, name: "Two Sum", slug: "two-sum", rating: 900 },
    { id: 5, name: "Climbing Stairs", slug: "climbing-stairs", rating: 1100 },
    { id: 6, name: "New Problem", slug: "not-in-snapshot", rating: 1300 }
  ] });
  mount({ judges: "leetcode" });
  await screen.findByText("New Problem");
  fireEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
  const input = screen.getByRole("searchbox", { name: "Search tags" });
  await screen.findByRole("menuitemcheckbox", { name: "Hashing" });
  expect(screen.queryByRole("menuitemcheckbox", { name: "Array" })).toBeNull();
  fireEvent.change(input, { target: { value: "knapsack" } });
  expect(await screen.findByText("Includes Knapsack")).toBeVisible();
  fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Dynamic Programming" }));
  expect(screen.getByText("Climbing Stairs")).toBeVisible();
  expect(screen.queryByText("New Problem")).toBeNull();
  expect(screen.queryByText("Two Sum")).toBeNull();
  fireEvent.change(input, { target: { value: "hash" } });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Hashing" }));
  expect(screen.getByText("Two Sum")).toBeVisible();
  expect(screen.getByText("Climbing Stairs")).toBeVisible();
  expect(screen.queryByText("New Problem")).toBeNull();
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "All tags" }));
  expect(screen.getByText("New Problem")).toBeVisible();
  expect(api.catalog).toHaveBeenCalledTimes(1);
});

it("merges legacy tags and full names into one removable filter across judges and imported solves", async () => {
  api.imports.mockResolvedValue([{ slug: "climbing-stairs", fallbackRating: 1200 }]);
  mount({ tags: "dp,Dynamic Programming" });
  expect(await screen.findByText("Climbing Stairs")).toBeVisible();
  expect(screen.getByRole("link", { name: /Other/ })).toBeVisible();
  expect(screen.queryByText("Pairs")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filter by tag" }));
  expect(screen.queryByRole("menuitemcheckbox", { name: "dp" })).toBeNull();
  const topic = screen.getByRole("menuitemcheckbox", { name: "Dynamic Programming" });
  expect(topic).toBeChecked();
  fireEvent.click(topic);
  expect(screen.getByText("Pairs")).toBeVisible();
  fireEvent.click(topic);
  expect(screen.getByText("Climbing Stairs")).toBeVisible();
  expect(screen.getByRole("link", { name: /Other/ })).toBeVisible();
  expect(screen.queryByText("Pairs")).toBeNull();
});

it("filters by rating and link and sorts without a second catalog query", async () => {
  mount({ minRating: 750 });
  await screen.findByText("Pairs");
  expect(screen.getByText("Ordering")).toBeVisible();
  expect(screen.getByTitle("Default rating · 1200")).toBeVisible();
  expect(screen.getByRole("link", { name: /Other/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Rating,/ }));
  expect(screen.getAllByRole("link", { name: /Pairs|Trees/ })[0]).toHaveTextContent("Trees");
  fireEvent.change(screen.getByLabelText("Search problems"), { target: { value: "https://leetcode.com/problems/pairs/description/" } });
  await waitFor(() => expect(screen.queryByText("Trees")).toBeNull());
  expect(screen.getByRole("button", { name: "Rating, sorted ascending" })).toBeVisible();
  expect(screen.getByText("Pairs")).toBeVisible();
  expect(api.catalog).toHaveBeenCalledTimes(1);
});

it("uses standard review, progress and reset actions without creating private copies", async () => {
  api.setStatus.mockImplementation(async input => {
    api.reviews.mockResolvedValue(input.status === null ? [] : [input]);
    return { ok: true };
  });
  mount({ judges: "leetcode" });
  const action = (name: string) => screen.getByRole("button", { name });
  await screen.findByText("Pairs");
  expect(screen.queryByRole("button", { name: /Save privately|Manage Pairs/ })).toBeNull();
  fireEvent.click(action("Review Pairs later"));
  expect(await screen.findByText("In review")).toBeVisible();
  await waitFor(() => expect(action("Mark Pairs as In Progress")).toBeEnabled());
  fireEvent.click(action("Mark Pairs as In Progress"));
  expect(await screen.findByText("In Progress")).toBeVisible();
  await waitFor(() => expect(action("Revert Pairs to standard status")).toBeEnabled());
  fireEvent.click(action("Revert Pairs to standard status"));
  await waitFor(() => expect(screen.queryByText("In Progress")).toBeNull());
  expect(api.setStatus.mock.calls.map(([input]) => input)).toEqual([
    { clistId: 3, status: "review_later" }, { clistId: 3, status: "in_progress" }, { clistId: 3, status: null }
  ]);
  expect(api.add).not.toHaveBeenCalled();
  expect(api.complete).not.toHaveBeenCalled();
  expect(api.catalog).toHaveBeenCalledTimes(1);
});

it("filters persisted statuses and keeps setup prompts off the shared page", async () => {
  api.reviews.mockResolvedValue([{ clistId: 3, status: "in_progress" }, { clistId: 2, status: "review_later" }]);
  api.progress.mockResolvedValue({ failed: true, expired: true, solves: [] });
  mount({ status: "in_progress" });
  await screen.findByText("Pairs");
  expect(screen.queryByText("Trees")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("heading", { name: "Problems" }).parentElement).not.toHaveTextContent(/CLIST|LeetCode/);
  expect(screen.queryByRole("link", { name: "CLIST" })).toBeNull();
});

it("keeps private copies in the private filter without leaking catalog entries", async () => {
  api.list.mockResolvedValue([{ id: 12, link: "https://leetcode.com/problems/pairs/", title: "My copy", rating: 1350, completed: false }]);
  mount({ judges: "private" });
  expect(await screen.findByRole("button", { name: "Manage My copy" })).toBeVisible();
  expect(screen.queryByRole("img", { name: "LeetCode" })).toBeNull();
  expect(screen.queryByText("Pairs")).toBeNull();
});

it("includes LeetCode in the normal judge filter and hides detected solves from unsolved results", async () => {
  api.progress.mockResolvedValue({ solves: [{ id: 2, slug: "trees" }] });
  mount({ status: undefined });
  await screen.findByText("Pairs");
  expect(screen.queryByText("Trees")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filter by judge" }));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "LeetCode" }));
  expect(screen.queryByText("Pairs")).toBeNull();
  expect(screen.getByRole("link", { name: /Other/ })).toBeVisible();
  expect(problemFilterUrlConfig.fromSearch({ judges: "leetcode" }).judgeSourceFilters).toEqual(["leetcode"]);
});

it("connects with a personal key and catches up automatically on a stale signed-in session", async () => {
  function Header() { useLeetcodeSync(); return null; }
  const stale = { username: "coder", checkedAt: 100, attemptedAt: 100, solves: [], failed: false, expired: false };
  api.connect.mockImplementation(async () => { api.progress.mockResolvedValue(stale); return stale; });
  api.sync.mockResolvedValue({ ...stale, attemptedAt: Date.now(), solves: [{ id: 3, slug: "pairs" }] });
  render(<QueryClientProvider client={new QueryClient()}><Header /><Connection /></QueryClientProvider>);
  const button = await screen.findByRole("button", { name: "Connect and sync" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.queryByRole("link", { name: /Paste solved problems from LeetCode|Fix missing solves|Link my LeetCode handle|Find my API key/ })).toBeNull();
  expect(screen.getByRole("link", { name: /setup tutorial/i })).toBeVisible();
  fireEvent.change(screen.getByLabelText("CLIST username"), { target: { value: "coder" } });
  fireEvent.change(screen.getByLabelText("CLIST API key"), { target: { value: "example" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect and sync" }));
  await screen.findByText(/Synced 1 solved problem from CLIST/);
  expect(screen.queryByRole("link", { name: /setup tutorial/i })).toBeNull();
  expect(api.connect).toHaveBeenCalledWith({ username: "coder", apiKey: "example" }, expect.anything());
  expect(api.sync).toHaveBeenCalledWith({ manual: false }, expect.anything());
  expect(api.sync).toHaveBeenCalledTimes(1);
  expect(api.progress).toHaveBeenCalledTimes(1);
  expect(navigate).not.toHaveBeenCalled();
});

function sendList(json: string, source?: Window) {
  const frame = document.querySelector("iframe")!;
  fireEvent(window, new MessageEvent("message", {
    origin: "null", source: source ?? frame.contentWindow, data: { type: "leetcode-solves", json }
  }));
}

function solvedResponse(...slugs: string[]) {
  const questions = slugs.map(titleSlug => ({ titleSlug, status: "AC" }));
  return JSON.stringify({ data: { problemsetQuestionList: { questions } } });
}

it("previews user-supplied progress locally and sends only checked, new slugs", async () => {
  const fourth = { id: 4, name: "Islands", slug: "islands", rating: 1425 };
  const fifth = { id: 5, name: "Paths", slug: "paths", rating: 1225 };
  api.catalog.mockResolvedValue({ ...catalog, entries: [...catalog.entries, fourth, fifth] });
  api.progress.mockResolvedValue({ username: "tester", solves: [fourth], checkedAt: 100, remaining: 12 });
  api.imports.mockResolvedValue([{ slug: "paths", fallbackRating: 1200 }]);
  api.importSolved.mockResolvedValue({ imported: 1 });
  render(<QueryClientProvider client={new QueryClient()}><LeetcodeProgressImport /></QueryClientProvider>);
  const input = await screen.findByTitle("Paste your LeetCode JSON");
  sendList(solvedResponse("pairs", "pairs", "islands", "paths", "trees", "ordering"));
  expect(screen.getByText(/3 new · 2 already completed · 1 repeated/)).toBeVisible();
  expect(screen.getByText("Default rating · 1200")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Ordering" }));
  expect(api.importSolved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Trees" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark completed (1)" }));
  expect(await screen.findByText(/Imported 1 LeetCode/)).toBeVisible();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/find-problems" });
  expect(api.importSolved).toHaveBeenCalledExactlyOnceWith({ slugs: ["pairs"] });
  expect(api.sync).not.toHaveBeenCalled();
  expect(input).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View completed LeetCode problems" }))
    .toHaveAttribute("href", "/find-problems?judges=leetcode&status=solved");
});

it.each([
  ["en", "Paste your LeetCode JSON", /No CLIST account needed/, /Everything on this list/],
  ["es", "Pega tu JSON de LeetCode", /No necesitas una cuenta de CLIST/, /Ya completaste todos/]
] as const)("validates local import results without a personal connection in %s", async (locale, label, hint, known) => {
  await i18n.changeLanguage(locale);
  try {
    api.catalog.mockResolvedValue({ ...catalog, entries: [
      { id: 4, name: "Two Sum", slug: "two-sum", rating: 1000 },
      { id: 5, name: "Merge Intervals", slug: "merge-intervals", rating: 1400 }
    ] });
    api.imports.mockResolvedValue([{ slug: "two-sum", fallbackRating: 400 }]);
    render(<QueryClientProvider client={new QueryClient()}><LeetcodeProgressImport /></QueryClientProvider>);
    expect(await screen.findByText(hint)).toBeVisible();
    const input = await screen.findByTitle(label);
    expect(screen.getByRole("link", { name: /history|historial/ })).toHaveAttribute("href", "/connect-judges/leetcode/import");
    const accountLink = screen.getByRole("link", { name: /JSON/ });
    expect(accountLink).toHaveAttribute("href", "https://leetcode.com/api/problems/all/");
    expect(accountLink).toHaveAttribute("target", "_blank");
    expect(input).toHaveAttribute("sandbox", "allow-scripts");
    expect(input).toHaveAttribute("src", "/tutorials/leetcode-archive.html#" + locale);
    expect(screen.queryByText(/Use titles or links instead|Usar títulos o enlaces en su lugar/)).toBeNull();
    for (const value of ["Merge Intervals", "https://leetcode.com/problems/merge-intervals/"]) {
      sendList(value);
      expect(screen.getByRole("alert")).toHaveTextContent("JSON");
      expect(screen.queryByRole("checkbox")).toBeNull();
    }
    sendList(solvedResponse("two-sum", "merge-intervals"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Merge Intervals" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Two Sum" })).toBeNull();
    sendList(solvedResponse("two-sum"));
    expect(screen.getByText(known)).toBeVisible();
    expect(api.importSolved).not.toHaveBeenCalled();
  } finally {
    await i18n.changeLanguage("en");
  }
});

async function pasteResponse(body: unknown) {
  render(<QueryClientProvider client={new QueryClient()}><LeetcodeProgressImport /></QueryClientProvider>);
  const input = await screen.findByTitle("Paste your LeetCode JSON");
  sendList(JSON.stringify(body));
  return input;
}

it("imports only reviewed solved slugs from a question list and never sends the response", async () => {
  api.importSolved.mockResolvedValue({ imported: 2 });
  await pasteResponse({ data: { problemsetQuestionListV2: { questions: [
    { titleSlug: "pairs", status: "SOLVED", extra: "private" },
    { titleSlug: "pairs", status: "ac" },
    { titleSlug: "trees", status: "ATTEMPTED" },
    { titleSlug: "trees", status: null },
    { titleSlug: "trees" },
    { titleSlug: "ordering", status: "SOLVED" }
  ] } } });
  expect(screen.getByText(/2 new · 0 already completed · 1 repeated · 3 without/)).toBeVisible();
  expect(api.importSolved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Mark completed (2)" }));
  await screen.findByText(/Imported 2 LeetCode/);
  expect(api.importSolved).toHaveBeenCalledExactlyOnceWith({ slugs: ["pairs", "ordering"] });
});

it("rejects counts, malformed JSON and GraphQL errors even when the text contains a title", async () => {
  await pasteResponse({ data: { matchedUser: { submitStats: { acSubmissionNum: [{ count: 415 }] } } } });
  expect(screen.getByRole("alert")).toHaveTextContent(/Totals alone/);
  for (const value of ["{\nPairs", JSON.stringify({ errors: [{}], data: {
    questionList: { questions: [{ status: "ac", titleSlug: "pairs" }] }
  } })]) {
    sendList(value);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  }
  expect(api.importSolved).not.toHaveBeenCalled();
});

it("accepts lists only from the sandbox and rejects raw log data", async () => {
  await pasteResponse({ data: { questionList: { questions: [] } } });
  sendList(solvedResponse("pairs"), window);
  expect(screen.queryByRole("checkbox")).toBeNull();
  sendList(JSON.stringify({ log: { entries: [{ request: { headers: ["private"] } }] } }));
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  sendList(solvedResponse("pairs"));
  expect(screen.getByText("Mark completed (1)")).toBeVisible();
  sendList("");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(api.importSolved).not.toHaveBeenCalled();
});

it("saves a large reviewed list in batches and resumes after a partial failure", async () => {
  const entries = Array.from({ length: 415 }, (_, id) => ({ id, name: "Example " + id, slug: "example-" + id, rating: 1200 }));
  api.catalog.mockResolvedValue({ ...catalog, entries });
  api.imports.mockResolvedValueOnce([]).mockResolvedValue(entries.slice(0, 100).map(e => ({
    slug: e.slug, fallbackRating: 1200
  })));
  api.importSolved.mockResolvedValueOnce({ imported: 100 }).mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async ({ slugs }) => ({ imported: slugs.length }));
  const input = await pasteResponse({ data: { userProgressQuestionList: {
    questions: entries.map(e => ({ titleSlug: e.slug, questionStatus: "SOLVED" }))
  } } });
  fireEvent.click(screen.getByText("Mark completed (415)"));
  await screen.findByText(/Couldn’t save/);
  expect(navigate).not.toHaveBeenCalled();
  expect(input).toBeInTheDocument();
  expect(api.importSolved).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByText("Mark completed (315)"));
  await screen.findByText(/Imported 315 LeetCode/);
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/find-problems" });
  expect(api.importSolved.mock.calls.map(([input]) => input.slugs.length)).toEqual([100, 100, 100, 100, 100, 15]);
  expect(api.importSolved.mock.calls.slice(2).flatMap(([input]) => input.slugs)).toEqual(entries.slice(100).map(e => e.slug));
});

it("shows all CLIST solves including missing catalog entries and finishes without manual import", async () => {
  const data = { username: "tester", checkedAt: 111, solves: [{ id: 3, slug: "pairs" }, { id: 99, slug: "not-yet-synced" }] };
  api.progress.mockResolvedValue(data);
  api.confirm.mockImplementation(async () => { api.progress.mockResolvedValue({ ...data, reviewed: true }); });
  render(<QueryClientProvider client={new QueryClient()}><Connection /></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "Pairs" })).toHaveAttribute("href", "https://leetcode.com/problems/pairs/");
  expect(screen.getByRole("link", { name: "Not Yet Synced" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Looks good, finish setup" }));
  expect(await screen.findByText("Setup complete")).toBeVisible();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/find-problems" });
  expect(api.confirm).toHaveBeenCalledExactlyOnceWith({ checkedAt: 111 });
  expect(api.importSolved).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review solves" }));
  expect(screen.getByRole("link", { name: "Pairs" })).toBeVisible();
});

it("stays on the solve review until confirmation succeeds", async () => {
  api.progress.mockResolvedValue({ username: "tester", checkedAt: 111, solves: [] });
  api.confirm.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true });
  render(<QueryClientProvider client={new QueryClient()}><Connection /></QueryClientProvider>);
  const finish = await screen.findByRole("button", { name: "Looks good, finish setup" });
  fireEvent.click(finish);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t confirm/);
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(finish);
  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/find-problems" }));
  expect(api.confirm).toHaveBeenCalledTimes(2);
});

it("offers the separate importer when CLIST returns zero", async () => {
  api.progress.mockResolvedValue({ username: "tester", checkedAt: 111, solves: [] });
  render(<QueryClientProvider client={new QueryClient()}><Connection /></QueryClientProvider>);
  expect(await screen.findByText(/didn’t report any solves/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Fix missing solves" })).toHaveAttribute("href", "/connect-judges/leetcode/import-solves");
  expect(api.confirm).not.toHaveBeenCalled();
});

it("syncs on connection and fills gaps without a shared catalog or a second CLIST call", async () => {
  api.catalog.mockResolvedValue(null);
  const request = Promise.withResolvers<unknown>();
  api.connect.mockReturnValue(request.promise);
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><Connection /></QueryClientProvider>);
  fireEvent.change(await screen.findByLabelText("CLIST username"), { target: { value: "coder" } });
  fireEvent.change(screen.getByLabelText("CLIST API key"), { target: { value: "example" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect and sync" }));
  expect(screen.getByRole("button", { name: /Syncing solved problems/ })).toBeDisabled();
  request.resolve({ username: "coder", checkedAt: 123, solves: [{ id: 8, slug: "two-sum" }] });
  expect(await screen.findByRole("link", { name: "Two Sum" })).toBeVisible();
  expect(screen.queryByLabelText("CLIST API key")).toBeNull();
  expect(api.sync).not.toHaveBeenCalled();
  view.rerender(<QueryClientProvider client={client}><LeetcodeProgressImport /></QueryClientProvider>);
  await screen.findByTitle("Paste your LeetCode JSON");
  sendList(solvedResponse("two-sum", "merge-intervals"));
  expect(screen.getByText(/1 already completed/)).toBeVisible();
  expect(screen.queryByLabelText(/Personal rating for problems/)).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Merge Intervals" })).toBeChecked();
  api.importSolved.mockImplementation(async () => {
    api.imports.mockResolvedValue([{ slug: "merge-intervals", fallbackRating: 1200 }]);
    return { imported: 1 };
  });
  fireEvent.click(screen.getByRole("button", { name: "Mark completed (1)" }));
  expect(await screen.findByText(/2 LeetCode completions/)).toBeVisible();
  expect(api.importSolved).toHaveBeenCalledExactlyOnceWith({ slugs: ["merge-intervals"] });
});

it("combines overlapping pages and applies difficulty defaults without losing selections", async () => {
  api.catalog.mockResolvedValue(null);
  api.importSolved.mockResolvedValue({ imported: 2 });
  const input = await pasteResponse({ data: { problemsetQuestionListV2: { totalLength: 415, questions: [
    { titleSlug: "two-sum", status: "ac", difficulty: "Easy" },
    { titleSlug: "ordering", status: "SOLVED" }
  ] } } });
  expect(screen.getByText(/2 of 415 problems/)).toBeVisible();
  expect(screen.getByText("Default rating · 400")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Ordering" }));
  fireEvent.click(screen.getByRole("button", { name: "Add another list" }));
  expect(input).not.toBeInTheDocument();
  sendList(JSON.stringify({ data: { questionList: { questions: [
    { titleSlug: "ordering", status: "AC" },
    { titleSlug: "paths", status: "AC", difficulty: "HARD" }
  ] } } }));
  expect(screen.getByRole("checkbox", { name: "Ordering" })).not.toBeChecked();
  expect(screen.getByText("Default rating · 2000")).toBeVisible();
  expect(screen.getByText(/3 new · 0 already completed · 1 repeated/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Mark completed (2)" }));
  await screen.findByText(/Imported 2 LeetCode/);
  expect(api.importSolved).toHaveBeenCalledExactlyOnceWith({
    slugs: ["two-sum", "paths"], difficulties: { "two-sum": "EASY", paths: "HARD" }
  });
});

it("distinguishes 42 new solves on the first page from 415 solves across nine pages", async () => {
  const slugs = Array.from({ length: 415 }, (_, i) => "problem-" + i);
  api.progress.mockResolvedValue({ solves: slugs.slice(0, 8).map((slug, i) => ({ id: i + 100, slug })) });
  api.catalog.mockResolvedValue(null);
  api.importSolved.mockImplementation(async ({ slugs }) => ({ imported: slugs.length }));
  const page = (offset: number) => ({ data: { problemsetQuestionListV2: {
    totalLength: slugs.length, questions: slugs.slice(offset, offset + 50).map(titleSlug => ({ titleSlug, status: "AC" }))
  } } });
  await pasteResponse(page(0));
  expect(screen.getByText(/50 of 415 problems/)).toBeVisible();
  expect(screen.getByText(/365 missing/)).toBeVisible();
  expect(screen.getByText(/42 new · 8 already completed/)).toBeVisible();
  for (let offset = 50; offset < slugs.length; offset += 50) {
    fireEvent.click(screen.getByText("Add another list"));
    sendList(JSON.stringify(page(offset)));
  }
  expect(screen.getByText(/415 of 415 unique problems/)).toBeVisible();
  expect(screen.queryByText(/missing\. Check/)).toBeNull();
  expect(screen.getByText("Review 9 lists")).toBeVisible();
  fireEvent.click(screen.getByText("Mark completed (407)"));
  await screen.findByText(/Imported 407 LeetCode/);
  expect(api.importSolved.mock.calls.flatMap(([input]) => input.slugs)).toEqual(slugs.slice(8));
});

it("counts existing CLIST solves in a full account list without resaving them", async () => {
  const slugs = Array.from({ length: 415 }, (_, i) => "example-" + i);
  api.catalog.mockResolvedValue(null);
  api.progress.mockResolvedValue({ solves: slugs.slice(0, 9).map((slug, id) => ({ slug, id: id + 1 })) });
  api.importSolved.mockImplementation(async ({ slugs }) => ({ imported: slugs.length }));
  await pasteResponse({ data: { questionList: {
    total: 415, questions: slugs.map(titleSlug => ({ titleSlug, status: "AC" }))
  } } });
  expect(screen.getByText(/415 of 415 unique problems/)).toBeVisible();
  expect(screen.getByText(/406 new · 9 already completed/)).toBeVisible();
  expect(api.importSolved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Mark completed (406)"));
  await screen.findByText(/Imported 406 LeetCode/);
  expect(api.importSolved.mock.calls.flatMap(([input]) => input.slugs)).toEqual(slugs.slice(9));
});

it("counts overlapping imports and CLIST solves once under LeetCode without the header link", async () => {
  api.progress.mockResolvedValue({ solves: [{ id: 3, slug: "pairs" }, { id: 2, slug: "trees" }] });
  api.reviews.mockResolvedValue([{ clistId: 3, status: "in_progress" }]);
  api.imports.mockResolvedValue([
    { slug: "pairs", fallbackRating: 400 }, { slug: "new-slug", fallbackRating: 2000 }
  ]);
  mount({ status: "solved" });
  expect(await screen.findByText("New Slug")).toBeVisible();
  expect(screen.getAllByText("Pairs")).toHaveLength(1);
  expect(screen.getByTitle("CLIST rating · 1200")).toBeVisible();
  expect(screen.getByTitle("Default rating · 2000")).toBeVisible();
  expect(screen.getAllByRole("img", { name: "LeetCode" })).toHaveLength(3);
  expect(within(screen.getByRole("table")).getAllByText("Completed")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Review New Slug later" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Review Trees later" })).toBeDisabled();
  expect(screen.queryByRole("img", { name: "User Problems" })).toBeNull();
  expect(screen.queryByRole("link", { name: /LeetCode completions|Import LeetCode solves/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filter by judge" }));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "LeetCode" }));
  expect(screen.queryByText("New Slug")).toBeNull();
  expect(screen.queryByText("Trees")).toBeNull();
});
