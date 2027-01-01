import type { RecapSubmission } from "@icpc-trainer/api";
import { JUDGES, SUBMISSION_STATUSES as V } from "@icpc-trainer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { i18n, initialLocale } from "./i18n/i18n.js";
import { LanguageButton } from "./i18n/LanguageButton.js";
import { LocaleProvider } from "./i18n/LocaleProvider.js";
import { ToasterProvider } from "./Toaster.js";
import { WeeklyRecapPage } from "./WeeklyRecapPage.js";
import { dateInput, dayStart } from "./recapModel.js";
import { queryKeys } from "./queryKeys.js";

const api = vi.hoisted(() => ({ roster: vi.fn(), activity: vi.fn(), save: vi.fn(),
  index: vi.fn(), pending: vi.fn(), tags: vi.fn(), completed: vi.fn(), readEntry: vi.fn(), saveEntry: vi.fn() }));
vi.mock("./trpc.js", () => ({ trpc: {
  recap: { roster: { query: api.roster }, activity: { query: api.activity } },
  problemJournal: { index: { query: api.index }, pending: { query: api.pending }, tags: { query: api.tags }, completed: { query: api.completed },
    read: { query: api.readEntry }, save: { mutate: api.saveEntry } },
  upsolving: { setProblemStatus: { mutate: api.save } }
} }));

const monday = new Date(2025, 1, 3, 10).getTime();
const week = dayStart(monday);
const attempt: RecapSubmission = {
  time: monday, judge: JUDGES.Codeforces, handle: "Ada", id: "34", status: V.WA,
  contestId: "100", problemId: "100A", problem: "Bridge", link: "https://codeforces.com/contest/100/problem/A",
  catalogId: 7, member: 1, manual: null, solved: false, editable: true
};
const rows = [
  { ...attempt, solved: true },
  { ...attempt, id: "35", time: monday + 60000, problem: "Lake", problemId: "100B" },
  { ...attempt, id: "36", time: monday + 120000, status: V.AC, solved: true }
];

const task = (id: number, displayProblemName = "Task " + id) => ({
  id, displayProblemName, problemLink: "#", contestName: null, solvedAt: monday - id
});
function mockQueue(problems: ReturnType<typeof task>[], logged: number[] = []) {
  api.pending.mockImplementation(async input => {
    const remaining = problems.filter(p => !logged.includes(p.id) && (!input || p.solvedAt < input.after.solvedAt));
    return { total: remaining.length, problems: remaining.slice(0, input?.limit ?? 1) };
  });
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  api.roster.mockResolvedValue({ owner: 3, members: [
    { id: 1, handle: "Ada", role: "profile", judge: "codeforces", latest: monday + 120000 },
    { id: 2, handle: "Bob", role: "friend", judge: "qoj", latest: monday }
  ] });
  api.activity.mockResolvedValue(rows);
  api.index.mockResolvedValue([]);
  mockQueue([task(7, "Bridge")]);
  api.readEntry.mockResolvedValue(null);
  api.tags.mockResolvedValue(["dp"]);
});
afterEach(async () => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
  document.documentElement.lang = initialLocale;
  await i18n.changeLanguage(initialLocale);
});
function show({ languagePicker = false } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><LocaleProvider>
    {languagePicker && <LanguageButton />}
    <ToasterProvider><WeeklyRecapPage /></ToasterProvider>
  </LocaleProvider></QueryClientProvider>);
  return client;
}

it("groups consecutive attempts under one title and navigates across problem switches", async () => {
  const data = [attempt, { ...attempt, id: "37", status: V.AC, time: monday + 90000 },
    { ...attempt, id: "38", problemId: "100B", problem: "Lake", time: monday + 120000 },
    { ...attempt, id: "39", time: monday + 150000 }];
  api.activity.mockResolvedValue(data);
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  const points = line.getAllByRole("button", { name: /#\d+$/ });
  expect(points).toHaveLength(4);
  const titles = line.getAllByRole("heading");
  expect(titles).toHaveLength(3);
  expect(line.getByText("Monday, Feb 3, 2025")).toBeVisible();
  expect(line.getByText("4 submissions")).toBeVisible();
  expect(line.getByText("1 solved")).toBeVisible();
  expect(titles[0]).toHaveTextContent(/Bridge.*×2/);
  expect(titles[1]).toHaveTextContent("Lake");
  expect(titles[2]).toHaveTextContent("Bridge");
  expect(points[0]).toHaveAccessibleName(/Bridge · Wrong answer/);
  expect(points[1]).toHaveAccessibleName(/Bridge · Accepted/);
  fireEvent.keyDown(points[3]!, { key: "Home" });
  expect(points[0]).toHaveFocus();
  fireEvent.keyDown(points[0]!, { key: "ArrowDown" });
  expect(points[1]).toHaveFocus();
  expect(screen.getByText("#37")).toBeVisible();
  fireEvent.keyDown(points[1]!, { key: "ArrowUp" });
  expect(points[0]).toHaveFocus();
  fireEvent.keyDown(points[0]!, { key: "End" });
  expect(points[3]).toHaveFocus();
  expect(screen.getByText("#39")).toBeVisible();
});

it("starts a new group at midnight and jumps to a day without filtering the week", async () => {
  api.activity.mockResolvedValue([...rows, { ...attempt, id: "37", time: dayStart(week, 1) }]);
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  expect(line.getAllByRole("heading")).toHaveLength(4);
  expect(screen.getByText("#37")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Monday.*3 submissions/ }));
  expect(screen.getByText("#34")).toBeVisible();
  expect(line.getAllByRole("button", { name: /#\d+$/ })).toHaveLength(4);
  expect(screen.getByText("1 Accepted")).toBeVisible();
  expect(screen.getByText("1 Attempted")).toBeVisible();
  expect(screen.getByRole("button", { name: /Wednesday/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Tuesday.*1 submission/ }));
  expect(screen.getByText("#37")).toBeVisible();
});

it("shows local calendar dates on day controls and sticky titles across New Year in both languages", async () => {
  const midnight = new Date(2025, 0, 1).getTime();
  api.roster.mockResolvedValue({ owner: 3, members: [
    { id: 1, handle: "Ada", role: "profile", judge: "codeforces", latest: midnight }
  ] });
  api.activity.mockResolvedValue([{ ...attempt, time: midnight - 1 }, { ...attempt, id: "35", time: midnight }]);
  show({ languagePicker: true });
  const timeline = within(await screen.findByRole("group", { name: "Timeline" }));
  const december = screen.getByRole("button", { name: /Tuesday, December 31/ });
  const january = screen.getByRole("button", { name: /Wednesday, January 1/ });
  expect(december).toHaveTextContent("Dec 31");
  expect(december).toHaveTextContent("12/31");
  expect(timeline.getByText("Tuesday, Dec 31, 2024")).toHaveAttribute("datetime", "2024-12-31");
  expect(timeline.getByText("Wednesday, Jan 1, 2025")).toHaveAttribute("datetime", "2025-01-01");
  expect(january).toHaveAttribute("aria-current", "date");
  fireEvent.keyDown(timeline.getByRole("button", { pressed: true }), { key: "ArrowUp" });
  expect(december).toHaveAttribute("aria-current", "date");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "es" } });
  expect(december).toHaveTextContent("31 dic");
  expect(december).toHaveTextContent("31/12");
  expect(timeline.getByText(/miércoles.*1.*ene.*2025/)).toHaveAttribute("datetime", "2025-01-01");
  fireEvent.click(screen.getByRole("button", { name: "Envío siguiente" }));
  expect(january).toHaveAttribute("aria-current", "date");
});

it("tracks the day while scrolling without changing the selected submission", async () => {
  api.activity.mockResolvedValue([attempt, { ...attempt, id: "35", time: dayStart(week, 1) },
    { ...attempt, id: "36", time: dayStart(week, 4) }]);
  show();
  const line = await screen.findByRole("group", { name: "Timeline" });
  const days = within(screen.getByRole("group", { name: "Jump to a day" }));
  // jsdom has no layout. Give each day a 200px section in a 300px viewport.
  Object.defineProperties(line, { scrollHeight: { value: 600 }, clientHeight: { value: 300 } });
  line.querySelectorAll("[data-day]").forEach((section, i) => {
    Object.defineProperty(section, "offsetTop", { value: i * 200 });
  });
  for (const [scrollTop, label] of [[210, /Tuesday/], [95, /Monday/], [300, /Friday/]] as const) {
    fireEvent.scroll(line, { target: { scrollTop } });
    expect(days.getByRole("button", { current: "date" })).toHaveAccessibleName(label);
    expect(screen.getByText("#36")).toBeVisible();
  }
  fireEvent.click(days.getByRole("button", { name: /Monday/ }));
  expect(days.getByRole("button", { current: "date" })).toHaveTextContent("Feb 3");
  expect(screen.getByText("#34")).toBeVisible();
});

it("adds one earlier week at a time, keeps the selection and tracks weekly totals across the boundary", async () => {
  const previous = dayStart(week, -7);
  const history = [{ ...attempt, id: "33", time: week - 1 }, ...rows];
  api.activity.mockImplementation(({ start, end }) => history.filter(row => row.time >= start && row.time < end));
  show();
  const line = await screen.findByRole("group", { name: "Timeline" });
  Object.defineProperties(line, { scrollHeight: { value: 1000 }, clientHeight: { value: 300 } });
  const first = line.querySelector("[data-week]")!;
  Object.defineProperty(first, "offsetTop", { get: () => first.previousElementSibling?.hasAttribute("data-week") ? 400 : 0 });
  Object.defineProperty(line.querySelector("[data-day]"), "offsetTop", { get: () => (first as HTMLElement).offsetTop });
  fireEvent.scroll(line, { target: { scrollTop: 200 } });
  fireEvent.scroll(line, { target: { scrollTop: 20 } });
  await within(line).findByRole("button", { name: /#33$/ });
  expect(api.activity).toHaveBeenCalledTimes(2);
  expect(api.activity).toHaveBeenLastCalledWith({ members: [1], start: previous, end: week }, expect.anything());
  expect(line.scrollTop).toBe(420);
  fireEvent.scroll(line, { target: { scrollTop: 180 } });
  expect(screen.getByRole("button", { name: "Choose a week" })).toHaveValue(dateInput(previous));
  expect(screen.getByText("0 Accepted")).toBeVisible();
  expect(screen.getByText("#36")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Sunday.*1 submission/ }));
  expect(screen.getByText("#33")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Next submission" }));
  expect(screen.getByText("#34")).toBeVisible();
  expect(screen.getByRole("button", { name: "Choose a week" })).toHaveValue(dateInput(week));
  expect(screen.getByText("1 Accepted")).toBeVisible();
  expect(api.activity).toHaveBeenCalledTimes(2);
});

it("keeps distant rows unmounted and restores focus across Home and End jumps", async () => {
  api.activity.mockImplementation(({ start }) => Array.from({ length: 48 }, (_, i) => ({
    ...attempt, id: String(start + i), time: start + i
  })));
  show();
  const line = await screen.findByRole("group", { name: "Timeline" });
  for (let count = 2; count <= 5; count++) {
    fireEvent.click(line.querySelector(".recap-load")!);
    await waitFor(() => expect(line.querySelectorAll("[data-week]")).toHaveLength(count));
  }
  const selected = () => line.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!;
  expect(line.querySelectorAll(".recap-point").length).toBeLessThan(5 * 48);
  expect(selected()).toHaveAccessibleName(new RegExp("#" + (week + 47) + "$"));
  fireEvent.keyDown(selected(), { key: "Home" });
  expect(selected()).toHaveFocus();
  expect(selected()).toHaveAccessibleName(new RegExp("#" + dayStart(week, -28) + "$"));
  fireEvent.keyDown(selected(), { key: "End" });
  expect(selected()).toHaveFocus();
  expect(selected()).toHaveAccessibleName(new RegExp("#" + (week + 47) + "$"));
  expect(api.activity).toHaveBeenCalledTimes(5);
});

it("can load past an empty week and retry a failed page without losing the timeline", async () => {
  api.activity.mockResolvedValueOnce(rows).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce([{ ...attempt, id: "32", time: dayStart(week, -12) }]);
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Load previous week" }));
  expect(await screen.findByText("No submissions this week")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Load previous week" }));
  const retry = await screen.findByRole("button", { name: /Try again/ });
  expect(screen.getByText("#36")).toBeVisible();
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: /#32$/ })).toBeVisible();
  expect(api.activity).toHaveBeenLastCalledWith({ members: [1], start: dayStart(week, -14), end: dayStart(week, -7) }, expect.anything());
  expect(screen.getByText("#36")).toBeVisible();
});

it("keeps the same week when a larger viewport clamps the scroll position", async () => {
  show();
  const line = await screen.findByRole("group", { name: "Timeline" });
  let height = 300;
  Object.defineProperties(line, { scrollHeight: { value: 600 }, clientHeight: { get: () => height } });
  fireEvent.scroll(line, { target: { scrollTop: 220 } });
  height = 560;
  fireEvent.scroll(line, { target: { scrollTop: 40 } });
  height = 600;
  fireEvent.scroll(line, { target: { scrollTop: 0 } });
  expect(screen.getByRole("button", { name: "Choose a week" })).toHaveValue(dateInput(week));
  expect(api.activity).toHaveBeenCalledTimes(1);
});

it("loads only one page per wheel gesture when a sparse week cannot scroll", async () => {
  api.activity.mockResolvedValueOnce([attempt]).mockResolvedValueOnce([{ ...attempt, id: "33", time: week - 1 }]);
  show();
  const line = await screen.findByRole("group", { name: "Timeline" });
  fireEvent.wheel(line, { deltaY: -50 });
  await within(line).findByRole("button", { name: /#33$/ });
  fireEvent.wheel(line, { deltaY: -10 });
  expect(api.activity).toHaveBeenCalledTimes(2);
  expect(screen.getByText("#34")).toBeVisible();
});

it("loads a newer week on downward scroll from history and stops at the latest activity", async () => {
  const history = [{ ...attempt, id: "33", time: week - 1 }, ...rows];
  api.activity.mockImplementation(({ start, end }) => history.filter(row => row.time >= start && row.time < end));
  show();
  await screen.findByText("#36");
  fireEvent.click(screen.getByLabelText("Previous week"));
  await screen.findByText("#33");
  const line = screen.getByRole("group", { name: "Timeline" });
  Object.defineProperties(line, { scrollHeight: { value: 600 }, clientHeight: { value: 300 } });
  fireEvent.scroll(line, { target: { scrollTop: 300 } });
  expect(await within(line).findByRole("button", { name: /#36$/ })).toBeVisible();
  expect(screen.getByText("#33")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Load next week" })).toBeNull();
  expect(api.activity).toHaveBeenCalledTimes(2);
});

it("offers whole local weeks and jumps directly to the chosen range", async () => {
  const history = [
    { ...attempt, id: "33", time: week - 1 },
    ...rows,
    { ...attempt, id: "37", time: dayStart(week, 7) }
  ];
  api.activity.mockImplementation(({ start, end }) => history.filter(row => row.time >= start && row.time < end));
  show();
  const date = await screen.findByRole("button", { name: "Choose a week" });
  expect(date).toHaveValue(dateInput(week));
  expect(await screen.findByText("Submission 3 of 3")).toBeVisible();
  expect(api.activity).toHaveBeenCalledWith({ start: week, end: dayStart(week, 7), members: [1] }, expect.anything());
  fireEvent.click(screen.getByLabelText("Previous week"));
  expect(await screen.findByText("#33")).toBeVisible();
  expect(date).toHaveValue(dateInput(dayStart(week, -7)));
  fireEvent.click(screen.getByLabelText("Next week"));
  expect(await screen.findByText("#36")).toBeVisible();
  fireEvent.click(date);
  const picker = within(screen.getByRole("dialog", { name: "Choose a week" }));
  expect(picker.getByRole("button", { pressed: true })).toHaveTextContent(/Feb 3.*9, 2025/);
  fireEvent.change(picker.getByLabelText("Year"), { target: { value: "2024" } });
  fireEvent.change(picker.getByLabelText("Month"), { target: { value: "11" } });
  expect(picker.getByRole("button", { name: /Dec 30, 2024.*Jan 5, 2025/ })).toBeVisible();
  fireEvent.change(picker.getByLabelText("Year"), { target: { value: "2025" } });
  fireEvent.change(picker.getByLabelText("Month"), { target: { value: "1" } });
  expect(api.activity).toHaveBeenCalledTimes(2);
  fireEvent.click(picker.getByRole("button", { name: /Feb 10.*16, 2025/ }));
  expect(await screen.findByText("#37")).toBeVisible();
  expect(date).toHaveValue(dateInput(dayStart(week, 7)));
  fireEvent.click(screen.getByRole("button", { name: "This week" }));
  expect(await screen.findByText("No submissions this week")).toBeVisible();
  expect(screen.getByLabelText("Next week")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Latest activity" }));
  expect(await screen.findByText("#36")).toBeVisible();
});

it("updates personal status without changing the verdict for the selected week", async () => {
  const client = show();
  client.setQueryData(queryKeys.upsolvingOverview, { rows: [], summary: {} });
  client.setQueryData(queryKeys.problemSnapshot, { personal: { manual: {} } });
  expect(await screen.findByText("Already solved on your profiles")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /#35$/ }));
  const group = await screen.findByRole("group", { name: "Status actions for Lake" });
  for (const [status, label] of [
    ["in_progress", "Mark Lake as In Progress"],
    ["review_later", "Review Lake later"],
    [null, "In review · Revert Lake to standard status"]
  ] as const) {
    api.activity.mockResolvedValue(rows.map(s => s.problem === "Lake" ? { ...s, manual: status } : s));
    fireEvent.click(within(group).getByRole("button", { name: label }));
    await waitFor(() => expect(api.save).toHaveBeenLastCalledWith({ feature: "recap", judge: "codeforces", problemJudgeId: "100B", status }));
    await waitFor(() => {
      const actions = within(group).getAllByRole("button");
      expect(actions[0]).toBeEnabled();
      expect(actions.map(button => button.getAttribute("aria-pressed"))).toEqual([
        String(status === "in_progress"), String(status === "review_later")
      ]);
    });
  }
  expect(client.getQueryState(queryKeys.upsolvingOverview)?.isInvalidated).toBe(true);
  expect(client.getQueryState(queryKeys.problemSnapshot)?.isInvalidated).toBe(true);
  expect(screen.getByRole("link", { name: "Lake" })).toBeVisible();
  expect(within(screen.getByLabelText("Selected submission")).getByText("Wrong answer")).toBeVisible();
});

it("counts distinct problems and lets the team inspect each shared submission once", async () => {
  api.activity.mockResolvedValue([...rows, { ...rows[2]!, member: 2, handle: "Bob" }]);
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  const points = line.getAllByRole("button", { name: /#3[4-6]$/ });
  expect(points).toHaveLength(3);
  expect(screen.getByText("1 Accepted")).toBeVisible();
  expect(screen.getByText("1 Attempted")).toBeVisible();
  expect(points[2]).toHaveAccessibleName(/Accepted · Ada, Bob/);
  expect(screen.getByText("#36")).toBeVisible();
  fireEvent.click(points[0]!);
  expect(screen.getByText("#34")).toHaveAttribute("href", "https://codeforces.com/contest/100/submission/34");
  fireEvent.click(screen.getByLabelText("Next submission"));
  expect(screen.getByText("#35")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Next submission"));
  fireEvent.pointerEnter(points[1]!, { pointerType: "mouse" });
  expect(screen.getByText("#36")).toBeVisible();
});

it("remembers chosen teammates for this account only", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Choose team handles" }));
  const modal = within(screen.getByRole("dialog"));
  fireEvent.click(modal.getByRole("checkbox", { name: /Bob/ }));
  fireEvent.click(modal.getByText("Done"));
  await waitFor(() => expect(api.activity).toHaveBeenLastCalledWith(expect.objectContaining({ members: [1, 2] }), expect.anything()));
  expect(localStorage.getItem("recap:team:3")).toBe("[1,2]");
});

it("opens a private journal beside the problem title and saves without changing selection or refetching the week", async () => {
  api.index.mockResolvedValueOnce([]).mockResolvedValue([7]);
  api.pending.mockResolvedValueOnce({ total: 1, problems: [task(7)] }).mockResolvedValue({ total: 0, problems: [] });
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  fireEvent.click(line.getByRole("button", { name: /#34$/ }));
  const icon = line.getByRole("button", { name: "Add journal entry for Bridge" });
  expect(icon.closest("h3")).toHaveTextContent("Bridge");
  expect(icon.previousElementSibling).toHaveTextContent("Bridge");
  expect(line.getByRole("button", { name: /#36$/ }).querySelector("button")).toBeNull();
  expect(screen.getByText("#34")).toBeVisible();
  expect(api.readEntry).not.toHaveBeenCalled();
  await waitFor(() => expect(api.tags).toHaveBeenCalledTimes(1));
  fireEvent.click(icon);
  expect(await screen.findByRole("dialog", { name: "Bridge" })).toBeVisible();
  expect(api.readEntry).toHaveBeenCalledWith(7, expect.anything());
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
  await line.findByRole("button", { name: "Edit journal entry for Bridge" });
  expect(screen.getByText("#34")).toBeVisible();
  expect(screen.getByRole("button", { name: "Journal" })).toBeDisabled();
  expect(api.saveEntry).toHaveBeenCalledWith({
    problemId: 7,
    entry: { context: "team", reasons: ["editorial", "misread"], tags: ["dp"], note: "Read the sample twice." }
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(api.save).not.toHaveBeenCalled();
  expect(api.activity).toHaveBeenCalledTimes(1);
  expect(api.completed).not.toHaveBeenCalled();
});

it("starts auto mode directly, deduplicates acceptances and skips saved and friend-only solves", async () => {
  const problems = ["First", "First", "Logged", "Friend only", "Last"];
  api.activity.mockResolvedValue(problems.map((name, i) => ({
    ...attempt, problem: name, problemId: name, id: String(i), time: monday + i * 1000,
    catalogId: [5, 5, 6, 7, 8][i], solved: i !== 3, status: V.AC
  })));
  const logged = [6];
  mockQueue([task(5, "First"), task(8, "Last")], logged);
  api.index.mockImplementation(async () => [...logged]);
  api.saveEntry.mockImplementation(async ({ problemId }) => { logged.push(problemId); });
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  expect(await line.findByRole("button", { name: "Edit journal entry for Logged" })).toBeVisible();
  expect(line.getAllByRole("button", { name: "Add journal entry for First" })).toHaveLength(1);
  expect(line.queryByRole("button", { name: /journal.*Friend only/ })).toBeNull();
  expect(api.index).toHaveBeenCalledTimes(1);
  const journal = screen.getByRole("button", { name: "Journal" });
  expect(journal).toHaveTextContent("2");
  fireEvent.click(journal);
  await screen.findByRole("dialog", { name: "First" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(api.completed).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  await screen.findByRole("dialog", { name: "Last" });
  fireEvent.click(await screen.findByRole("button", { name: "Smooth solve" }));
  fireEvent.click(screen.getByRole("button", { name: "Save & finish" }));
  await waitFor(() => expect(journal).toHaveTextContent("1"));
  expect(logged).toEqual([6, 8]);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(journal);
  await screen.findByRole("dialog", { name: "First" });
  expect(screen.getByText("1 of 1")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Smooth solve" }));
  fireEvent.click(screen.getByRole("button", { name: "Save & finish" }));
  await waitFor(() => expect(journal).toBeDisabled());
  expect(line.getAllByRole("button", { name: "Edit journal entry for First" })).toHaveLength(1);
  expect(api.activity).toHaveBeenCalledTimes(1);
});

it("retries a failed journal queue without queueing already logged solves", async () => {
  api.index.mockResolvedValue([7]);
  api.pending.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({ total: 0, problems: [] });
  show();
  fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
  await screen.findByRole("button", { name: "Edit journal entry for Bridge" });
  expect(await screen.findByRole("button", { name: "Journal" })).toBeDisabled();
  expect(api.readEntry).not.toHaveBeenCalled();
  expect(api.activity).toHaveBeenCalledTimes(1);
});

it("journals across weeks and undated completions even when the visible week is empty", async () => {
  api.activity.mockResolvedValue([]);
  mockQueue([task(10, "Recent"), task(11, "Older"), task(12, "Personal")]);
  api.saveEntry.mockResolvedValue(undefined);
  show({ languagePicker: true });
  await screen.findByText("No submissions this week");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "es" } });
  const journal = screen.getByRole("button", { name: "Diario" });
  await waitFor(() => expect(journal).toHaveTextContent("3"));
  fireEvent.click(journal);
  await screen.findByRole("dialog", { name: "Recent" });
  expect(screen.getByText("1 de 3")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Sin dificultad" }));
  fireEvent.click(screen.getByRole("button", { name: "Guardar y seguir" }));
  await screen.findByRole("dialog", { name: "Older" });
  expect(screen.getByText("2 de 3")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Omitir" }));
  await screen.findByRole("dialog", { name: "Personal" });
  expect(screen.getByText("3 de 3")).toBeVisible();
  expect(api.readEntry).not.toHaveBeenCalled();
  expect(api.activity).toHaveBeenCalledTimes(1);
  expect(api.pending).toHaveBeenCalledTimes(2);
});

it("preloads the first problem and three more, then refills just one slot per save or skip", async () => {
  const logged: number[] = [];
  mockQueue(Array.from({ length: 10 }, (_, i) => task(i + 1)), logged);
  api.saveEntry.mockImplementation(async ({ problemId }) => logged.push(problemId));
  show();
  const button = await screen.findByRole("button", { name: "Journal" });
  await waitFor(() => expect(api.pending).toHaveBeenCalledTimes(2));
  expect(api.pending.mock.calls.map(call => call[0])).toEqual([
    undefined, { after: { id: 1, solvedAt: monday - 1 }, limit: 3 }
  ]);
  expect(api.tags).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  expect(screen.getByRole("dialog", { name: "Task 1" })).toBeVisible();
  expect(api.pending).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Smooth solve" }));
  fireEvent.click(screen.getByRole("button", { name: "Save & next" }));
  await screen.findByText("2 of 10");
  expect(api.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ problemId: 1, createOnly: true }));
  for (let i = 2; i <= 10; i++) {
    await waitFor(() => expect(api.pending).toHaveBeenCalledTimes(Math.min(8, i + 1)));
    expect(await screen.findByRole("dialog", { name: "Task " + i })).toBeVisible();
    if (i < 10) fireEvent.click(screen.getByText("Skip"));
  }
  expect(api.pending.mock.calls.slice(2).map(call => call[0])).toEqual(
    [4, 5, 6, 7, 8, 9].map(id => ({ after: { id, solvedAt: monday - id }, limit: 1 })));
  expect(api.completed).not.toHaveBeenCalled();
  expect(api.readEntry).not.toHaveBeenCalled();
  expect(api.index).toHaveBeenCalledTimes(1);
  expect(api.activity).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await waitFor(() => expect(button).toHaveTextContent("9"));
  fireEvent.click(button);
  expect(await screen.findByRole("dialog", { name: "Task 2" })).toBeVisible();
});

it("opens the first form immediately while the background request is still pending", async () => {
  let resolve!: (value: unknown) => void;
  const delayed = new Promise(done => { resolve = done; });
  api.pending.mockResolvedValueOnce({ total: 4, problems: [task(1)] }).mockReturnValueOnce(delayed);
  show();
  const button = await screen.findByRole("button", { name: "Journal" });
  await waitFor(() => expect(api.pending).toHaveBeenCalledTimes(2));
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Smooth solve" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  resolve({ total: 3, problems: [task(2), task(3), task(4)] });
  await screen.findByRole("dialog", { name: "Task 2" });
  expect(api.pending).toHaveBeenCalledTimes(2);
  expect(api.readEntry).not.toHaveBeenCalled();
});

it("keeps undated personal completions accessible without loading a team or the whole catalog", async () => {
  api.roster.mockResolvedValue({ owner: 3, members: [] });
  api.completed.mockResolvedValue({ problems: [{ id: 42, displayProblemName: "Personal task", problemLink: "#", contestName: null }], more: false });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "All completed problems" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add journal entry for Personal task" }));
  await screen.findByRole("dialog", { name: "Personal task" });
  expect(api.readEntry).toHaveBeenCalledWith(42, expect.anything());
  expect(api.activity).not.toHaveBeenCalled();
});
