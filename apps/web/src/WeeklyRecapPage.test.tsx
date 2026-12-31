import type { RecapSubmission } from "@icpc-trainer/api";
import { JUDGES, SUBMISSION_STATUSES as V } from "@icpc-trainer/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToasterProvider } from "./Toaster.js";
import { WeeklyRecapPage } from "./WeeklyRecapPage.js";
import { dateInput, dayStart } from "./recapModel.js";
import { queryKeys } from "./queryKeys.js";

const api = vi.hoisted(() => ({ roster: vi.fn(), activity: vi.fn(), save: vi.fn() }));
vi.mock("./trpc.js", () => ({ trpc: {
  recap: { roster: { query: api.roster }, activity: { query: api.activity } },
  upsolving: { setProblemStatus: { mutate: api.save } }
} }));

const monday = new Date(2025, 1, 3, 10).getTime();
const week = dayStart(monday);
const attempt: RecapSubmission = {
  time: monday, judge: JUDGES.Codeforces, handle: "Ada", id: "34", status: V.WA,
  contestId: "100", problemId: "100A", problem: "Bridge", link: "https://codeforces.com/contest/100/problem/A",
  member: 1, manual: null, solved: false, editable: true
};
const rows = [
  { ...attempt, solved: true },
  { ...attempt, id: "35", time: monday + 60000, problem: "Lake", problemId: "100B" },
  { ...attempt, id: "36", time: monday + 120000, status: V.AC, solved: true }
];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  api.roster.mockResolvedValue({ owner: 3, members: [
    { id: 1, handle: "Ada", role: "profile", judge: "codeforces", latest: monday + 120000 },
    { id: 2, handle: "Bob", role: "friend", judge: "qoj", latest: monday }
  ] });
  api.activity.mockResolvedValue(rows);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.resetAllMocks(); });
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToasterProvider><WeeklyRecapPage /></ToasterProvider></QueryClientProvider>);
  return client;
}

it("groups consecutive attempts under one title and navigates across problem switches", async () => {
  const data = [attempt, { ...attempt, id: "37", status: V.AC, time: monday + 90000 },
    { ...attempt, id: "38", problemId: "100B", problem: "Lake", time: monday + 120000 },
    { ...attempt, id: "39", time: monday + 150000 }];
  api.activity.mockResolvedValue(data);
  show();
  const line = within(await screen.findByRole("group", { name: "Timeline" }));
  const points = line.getAllByRole("button");
  expect(points).toHaveLength(4);
  const titles = line.getAllByRole("heading");
  expect(titles).toHaveLength(3);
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
  expect(line.getAllByRole("button")).toHaveLength(4);
  expect(screen.getByText("1 Accepted")).toBeVisible();
  expect(screen.getByText("1 Attempted")).toBeVisible();
  expect(screen.getByRole("button", { name: /Wednesday/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Tuesday.*1 submission/ }));
  expect(screen.getByText("#37")).toBeVisible();
});

it("requests a local Monday through Sunday and lets any date pick its week", async () => {
  const history = [
    { ...attempt, id: "33", time: week - 1 },
    ...rows,
    { ...attempt, id: "37", time: dayStart(week, 7) }
  ];
  api.activity.mockImplementation(({ start, end }) => history.filter(row => row.time >= start && row.time < end));
  show();
  const date = await screen.findByLabelText("Choose a week");
  expect(date).toHaveValue(dateInput(week));
  expect(await screen.findByText("Submission 3 of 3")).toBeVisible();
  expect(api.activity).toHaveBeenCalledWith({ start: week, end: dayStart(week, 7), members: [1] }, expect.anything());
  fireEvent.click(screen.getByLabelText("Previous week"));
  expect(await screen.findByText("#33")).toBeVisible();
  expect(date).toHaveValue(dateInput(dayStart(week, -7)));
  fireEvent.click(screen.getByLabelText("Next week"));
  expect(await screen.findByText("#36")).toBeVisible();
  fireEvent.change(date, { target: { value: dateInput(dayStart(week, 10)) } });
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
    await waitFor(() => expect(api.save).toHaveBeenLastCalledWith({ judge: "codeforces", problemJudgeId: "100B", status }));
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
