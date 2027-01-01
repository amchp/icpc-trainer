import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContestDetail, ContestTimeline } from "./ContestDetailPage.js";
import { getFirstUserRedirectUrl } from "./firstUserFlow.js";
import { queryKeys } from "./queryKeys.js";
import { router } from "./router.js";

describe("contest detail", () => {
  afterEach(cleanup);
  it("shows the matching contest as soon as history opens", () => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    client.setQueryData(queryKeys.upsolvingContests, { contests: [
      { judge: "qoj", judgeId: "42", name: "Other", link: "#" },
      { judge: "codeforces", judgeId: "42", name: "Round", link: "https://codeforces.com/contest/42" }
    ] });
    render(<QueryClientProvider client={client}><ContestDetail judge="codeforces" judgeId="42" /></QueryClientProvider>);
    expect(screen.getByRole("heading")).toHaveTextContent("Round");
    expect(screen.getByRole("status")).toHaveTextContent("Loading contest results");
  });
  it("shows untimed QOJ progress and links to the contest's own submissions and standings", () => {
    const client = new QueryClient();
    const link = "https://qoj.ac/contest/1113";
    client.setQueryData([...queryKeys.contestDetail, "qoj", "1113"], {
      name: "Cup", link, timeline: { state: "totals" },
      catalog: ["accepted", "tried", null].map((progress, i) => ({
        name: `Task ${i}`, link: `${link}/problem/${i}`, solves: 5, progress
      }))
    });
    render(<QueryClientProvider client={client}><ContestDetail judge="qoj" judgeId="1113" /></QueryClientProvider>);
    for (const tab of ["submissions", "standings"]) {
      const anchor = screen.getByRole("link", { name: `QOJ ${tab}` });
      expect(anchor).toHaveAttribute("href", `${link}/${tab}`);
      expect(anchor).toHaveAttribute("target", "_blank");
    }
    expect(screen.getByText(/include practice/)).toBeVisible();
    expect(screen.getByRole("link", { name: /Task 0 · Accepted/ })).toHaveAttribute("href", `${link}/problem/0`);
    expect(screen.getByRole("link", { name: /Task 1 · Tried/ })).toBeVisible();
    expect(screen.getByRole("link", { name: /Task 2 · No record/ })).toBeVisible();
    expect(screen.queryByText("Peer median")).not.toBeInTheDocument();
  });
  it("returns to the protected detail route after sign-in", async () => {
    await router.navigate({to: "/contests/$judge/$judgeId", params: {judge:"codeforces",judgeId:"42"}});
    expect(router.state.matches.at(-1)?.routeId).toBe("/app/contests/$judge/$judgeId");
    expect(getFirstUserRedirectUrl({pathname:"/contests/codeforces/42", search:""})).toBe("/contests/codeforces/42");
  });
  it("shows the field, the only solver and a missing time without fabricated gaps", () => {
    const base = { index:"A", name:"Bridge", solved:true, elapsed:240, known:10, solves:0, timed:0, median:null, q1:null, q3:null };
    render(<ContestTimeline contestLink="https://codeforces.com/contest/42" duration={18000} run={{
      profile:"handle", peers:10, size:3, virtual:true, bySolved:[], problems:[
        base, {...base,index:"B",name:"Journey",elapsed:null,solves:3,timed:2,median:300,q1:210,q3:390}
      ]
    }}/>);
    expect(screen.getByRole("link", { name: /Journey/ })).toHaveAttribute("href", "https://codeforces.com/contest/42/problem/B");
    expect(screen.getByText("Only you")).toBeInTheDocument();
    expect(screen.getByText("2 timed")).toBeInTheDocument();
    expect(screen.getByText("Solved · time missing")).toBeInTheDocument();
    expect(screen.getByText("Peer median")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compare with" })).toBeDisabled();
  });

  it("explains the limited comparison only for regular Codeforces rounds", () => {
    const run = { profile: "me", peers: 4, size: 1, virtual: false, bySolved: [], problems: [] };
    const view = render(<ContestTimeline contestLink="https://codeforces.com/contest/2034" duration={10800}
      run={{ ...run, comparison: "friends" }} />);
    expect(screen.getByRole("note")).toHaveTextContent("Only friends with official or completed virtual runs");
    expect(screen.getByRole("button", { name: "Compare with" })).toHaveTextContent("Friends (4)");
    view.rerender(<ContestTimeline contestLink="https://codeforces.com/gym/100001" duration={18000} run={run} />);
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("pools QOJ participants by default and resets the solve filter when switching fields", () => {
    const group = (times: number[]) => ({
      total: 1, peers: times.length, stats: { A: { solves: times.length, times } }
    });
    render(<ContestTimeline contestLink="https://qoj.ac/contest/407" duration={18000} run={{
      comparison: "qoj", profile: "me", size: 1, virtual: true, peers: 1,
      bySolved: [group([900])], qojOriginal: [group([120, 300]), {
        total: 0, peers: 1, stats: { A: { solves: 0, times: [] } }
      }],
      problems: [{ index: "A", name: "Cake", solved: true, elapsed: 600,
        known: 1, solves: 1, timed: 1, median: 900, q1: 900, q3: 900 }]
    }} />);
    const field = screen.getByRole("combobox", { name: "Compare with" });
    const solves = screen.getByRole("button", { name: "Filter by solve count" });
    const chart = screen.getByRole("img");
    expect(field).toHaveDisplayValue("All participants (4)");
    expect(chart).toHaveAccessibleName(/Your time 0:10 · Median 0:05 · 3 timed/);
    expect(screen.getByRole("link")).toHaveTextContent("3 / 4");
    fireEvent.click(solves);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "1 solve 3 entries" }));
    expect(screen.getByRole("link")).toHaveTextContent("3 / 3");
    fireEvent.keyDown(solves, { key: "Escape" });
    fireEvent.change(field, { target: { value: "original" } });
    expect(field).toHaveDisplayValue("Original teams (3)");
    expect(solves).toHaveTextContent("All solve counts");
    expect(chart).toHaveAccessibleName(/Your time 0:10 · Median 0:03 · 2 timed/);
    expect(screen.getByRole("link")).toHaveTextContent("2 / 3");
    fireEvent.change(field, { target: { value: "virtual" } });
    expect(field).toHaveDisplayValue("Virtual participants (1)");
    expect(chart).toHaveAccessibleName(/Your time 0:10 · Median 0:15 · 1 timed/);
    expect(screen.getByRole("link")).toHaveTextContent("1 / 1");
  });

  function renderFilter() {
    const miss = { solves: 0, times: [] };
    return render(<ContestTimeline contestLink="https://codeforces.com/gym/104596/" duration={18000} run={{
      profile: "handle", size: 3, virtual: true, peers: 4,
      problems: [
        { index: "B", name: "Bridge", solved: true, elapsed: 600, known: 4, solves: 3, timed: 3, median: 480, q1: 360, q3: 690 },
        { index: "A", name: "Tunnel", solved: false, elapsed: null, known: 4, solves: 1, timed: 0, median: null, q1: null, q3: null }
      ],
      bySolved: [
        { total: 0, peers: 1, stats: { A: miss, B: miss } },
        { total: 1, peers: 2, stats: { A: miss, B: { solves: 2, times: [240, 480] } } },
        { total: 2, peers: 1, stats: { A: { solves: 1, times: [] }, B: { solves: 1, times: [900] } } }
      ]
    }} />);
  }

  it("opens solved and unsolved problems by index in a new tab regardless of timeline order", () => {
    renderFilter();
    for (const [name, index] of [[/Bridge/, "B"], [/Tunnel/, "A"]] as const) {
      const row = screen.getByRole("link", { name });
      expect(row).toHaveAttribute("href", `https://codeforces.com/gym/104596/problem/${index}`);
      expect(row).toHaveAttribute("target", "_blank");
      expect(row).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("keeps close attempts at their own times with an individual h:mm tooltip", () => {
    const problem = { index: "A", name: "Bridge", solved: true, elapsed: 1200, known: 1, solves: 1,
      timed: 1, median: 500, q1: 500, q3: 500 };
    const { container } = render(<ContestTimeline contestLink="https://codeforces.com/gym/42" duration={18000} run={{
      profile: "me", peers: 1, virtual: true, size: 1, bySolved: [],
      problems: [
        { ...problem, attempts: [
          { verdict: "WA", elapsed: 0 }, { verdict: "TLE", elapsed: 1198 },
          { verdict: "RTE", elapsed: 1199 }, { verdict: "AC", elapsed: 1200 }
        ] },
        { ...problem, index: "B", solved: false, elapsed: null, attempts: [{ verdict: "MLE", elapsed: 9000 }] },
        { ...problem, index: "C", attempts: [] }
      ]
    }} />);
    const marks = container.querySelectorAll<HTMLElement>(".ct-mark");
    expect(marks).toHaveLength(6);
    expect(marks[3]?.querySelector('[data-verdict="AC"]')).toBeInTheDocument();
    expect(new Set(Array.from(marks).slice(1, 4).map(m => m.style.marginTop)).size).toBe(3);
    expect(marks[3]!.style.marginTop).toBe("0px");
    expect(marks[5]).toHaveStyle({ left: "50%" });
    expect(screen.getAllByRole("img")[0]).toHaveAccessibleName(/Runtime error · 0:19 · Accepted · 0:20/);
    const attempts = [
      [1198, "Time limit exceeded", "0:19"], [1199, "Runtime error", "0:19"], [1200, "Accepted", "0:20"]
    ] as const;
    attempts.forEach(([elapsed, verdict, time], i) => {
      const mark = marks[i + 1]!;
      expect(parseFloat(mark.style.left)).toBeCloseTo(elapsed / 18000 * 100);
      fireEvent.mouseEnter(mark);
      const tip = screen.getByRole("tooltip");
      expect(tip).toHaveTextContent(verdict);
      expect(tip.querySelector("strong")?.textContent).toBe(time);
      fireEvent.mouseLeave(mark);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
    fireEvent.mouseEnter(marks[5]!);
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Memory limit exceeded.*2:30$/);
    fireEvent.mouseLeave(marks[5]!);
    expect(container.querySelectorAll('.ct-track [data-verdict="AC"]')).toHaveLength(2);
  });

  it("fits five simultaneous attempts in the usual row height without covering the acceptance", () => {
    const { container } = render(<ContestTimeline contestLink="https://codeforces.com/gym/42" duration={18000} run={{
      profile: "me", peers: 1, virtual: true, size: 1, bySolved: [],
      problems: [{
        index: "A", name: "Bridge", solved: true, elapsed: 9000, known: 1, solves: 1,
        timed: 1, median: 500, q1: 500, q3: 500,
        attempts: Array.from({ length: 4 }, () => ({ verdict: "WA", elapsed: 9000 }))
      }]
    }} />);
    const track = container.querySelector<HTMLElement>(".ct-track")!;
    const marks = track.querySelectorAll<HTMLElement>(".ct-mark");
    expect(marks).toHaveLength(5);
    expect(track.style.minHeight).toBe("");
    expect(Array.from(marks, mark => mark.style.left)).toEqual(Array(5).fill("50%"));
    expect(new Set(Array.from(marks, mark => mark.style.marginTop)).size).toBe(5);
    expect(marks[4]!.style.marginTop).toBe("0px");
  });

  it("pools solve times across checked totals and keeps the team's own time fixed", () => {
    const { container } = renderFilter();
    const trigger = screen.getByRole("button", { name: "Compare with" });
    expect(trigger).toHaveTextContent("All teams (4)");
    fireEvent.click(trigger);
    const one = screen.getByRole("menuitemcheckbox", { name: "1 solve 2 teams" });
    const two = screen.getByRole("menuitemcheckbox", { name: "2 solves 1 team" });
    const [first, second] = screen.getAllByRole("img");
    fireEvent.click(one);
    expect(first).toHaveAccessibleName(/Your time 0:10 · Median 0:06/);
    expect(container.querySelector(".ct-rate")).toHaveTextContent("2 / 2");
    fireEvent.click(two);
    expect(one).toHaveAttribute("aria-checked", "true");
    expect(two).toHaveAttribute("aria-checked", "true");
    expect(trigger).toHaveTextContent("1, 2 solves");
    expect(trigger).toHaveTextContent("3 teams");
    expect(first).toHaveAccessibleName(/Your time 0:10 · Median 0:08 · 3 timed/);
    expect(container.querySelector(".ct-track .ct-range")).toHaveStyle({ left: "2%" });
    expect(container.querySelector(".ct-rate")).toHaveTextContent("3 / 3");
    expect(container.querySelectorAll(".ct-rate")[1]).toHaveTextContent("1 / 3");
    expect(second).toHaveAccessibleName(/No peer time · 0 timed/);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "All teams (4)" }));
    expect(container.querySelector(".ct-rate")).toHaveTextContent("3 / 4");
    expect(one).toHaveAttribute("aria-checked", "false");
    const zero = screen.getByRole("menuitemcheckbox", { name: "0 solves 1 team" });
    fireEvent.click(zero);
    expect(first).toHaveAccessibleName(/Your time 0:10 · No peer time/);
    expect(container.querySelector(".ct-rate")).toHaveTextContent("0 / 1");
    expect(screen.queryByText("Only you")).toBeNull();
    fireEvent.click(zero);
    expect(trigger).toHaveTextContent("All teams (4)");
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("navigates solve counts with the keyboard and returns focus on Escape", () => {
    renderFilter();
    const trigger = screen.getByRole("button", { name: "Compare with" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const items = screen.getAllByRole("menuitemcheckbox");
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(items[0]!, { key: "ArrowUp" });
    expect(items.at(-1)).toHaveFocus();
    fireEvent.keyDown(items.at(-1)!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });
});
