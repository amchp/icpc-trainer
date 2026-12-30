import { describe, expect, it } from "vitest";
import { analyzeStandings } from "../../judges/contestTimeline.js";
import type { CodeforcesStandings } from "../../judges/codeforces.js";

const ac = (time?: number) => ({ points: 1, type: "FINAL", bestSubmissionTimeSeconds: time });
const miss = { points: 0, type: "FINAL" };
const entry = (handles: string[], time: number, mode = "VIRTUAL", start = 100) => ({
  party: { participantType: mode, startTimeSeconds: start, members: handles.map(handle => ({ handle })) },
  rank: 1, points: 1, penalty: 0, problemResults: [ac(time), miss, miss]
});
const own = { ...entry(["Alpha","Beta"], 200), problemResults: [ac(200), ac(80), miss] };
const standings: CodeforcesStandings = {
  contest: { id: 1, name: "Cup", phase: "FINISHED", frozen: false, type: "ICPC", durationSeconds: 300 },
  problems: ["A","B","C"].map(index => ({ index, name: index })),
  rows: [own]
};

describe("contest timeline", () => {
  it("compares every eligible roster once and returns anonymous distributions in acceptance order", () => {
    const comparison = analyzeStandings({ ...standings, rows: [
      own, entry(["x","y"], 80), entry(["y","x"], 170,"VIRTUAL",200), entry(["w","z"], 120),
      entry(["solo"], 20), entry(["other","Beta"], 40), entry(["other","c"], 10,"CONTESTANT"),
      entry(["a","b"], 10, "PRACTICE"), entry(["pending","late"], 5, "VIRTUAL", 990)
    ] }, ["alpha"], { now: 1000 });
    if (comparison.state !== "ready") throw Error(comparison.state);
    expect(comparison.runs).toHaveLength(1);
    const run = comparison.runs[0]!;
    expect(run.peers).toBe(3);
    expect(run.problems.map(p => p.index)).toEqual(["B","A","C"]);
    expect(run.problems[1]).toMatchObject({known:3, solves:3, timed:3, median:80, q1:50, q3:100});
    expect(run.problems[0]).toMatchObject({solved:true, elapsed:80, solves:0, median:null});
    expect(run.problems[2]).toMatchObject({solved:false, elapsed:null});
    expect(JSON.stringify(run)).not.toContain("members");
  });

  it("includes every team size and groups by exact confirmed solves, including zero", () => {
    const comparison = analyzeStandings({ ...standings, rows: [
      own,
      entry(["x", "y", "z"], 90),
      entry(["solo"], 30),
      { ...entry(["p", "q"], 0), problemResults: [miss, miss, miss] },
      { ...entry(["r"], 0), problemResults: [ac(), ac(75), miss] },
      { ...entry(["s"], 0), problemResults: [ac(10), miss] }
    ] }, ["Alpha"]);
    if (comparison.state !== "ready") throw Error(comparison.state);
    const run = comparison.runs[0]!;
    expect(run.peers).toBe(5);
    expect(run.problems[1]).toMatchObject({ index: "A", known: 5, solves: 4, timed: 3, median: 30 });
    expect(run.bySolved.map(g => [g.total, g.peers])).toEqual([[0, 1], [1, 2], [2, 1]]);
    expect(run.bySolved[0]?.stats.A).toEqual({ solves: 0, times: [] });
    expect(run.bySolved[1]?.stats.A).toEqual({ solves: 2, times: [30, 90] });
    expect(run.bySolved[2]?.stats.A).toEqual({ solves: 1, times: [] });
    expect(run.bySolved[2]?.stats.B).toEqual({ solves: 1, times: [75] });
  });

  it("compares a solo run against multi-person teams too", () => {
    const comparison = analyzeStandings({ ...standings, rows: [own, entry(["solo"], 20)] }, ["solo"]);
    if (comparison.state !== "ready") throw Error(comparison.state);
    expect(comparison.runs[0]?.bySolved).toMatchObject([{ total: 2, peers: 1 }]);
  });

  it("keeps one timed peer, counts untimed solves and excludes preliminary or missing outcomes", () => {
    const comparison = analyzeStandings({ ...standings, rows: [
      own, entry(["p","q"], 0), entry(["r","s"], 2147483647),
      {...entry(["t","u"], 0), problemResults:[miss, ac()]},
      {...entry(["v","w"], 0), problemResults:[{...ac(40),type:"PRELIMINARY"}]}
    ] }, ["Alpha"]);
    if (comparison.state !== "ready") throw Error(comparison.state);
    const problems = comparison.runs[0]!.problems;
    expect(problems[1]).toMatchObject({known:3, solves:2, timed:1, median:0});
    expect(problems[0]).toMatchObject({known:3, solves:1, timed:0, median:null});
    expect(problems[2]).toMatchObject({known:2, solves:0, median:null});
  });

  it("places only the synced roster's in-window attempts, deduplicated and ordered, even for unsolved problems", () => {
    const submission = (id: string, at: number, verdict: "AC" | "WA" | "TLE" | "RTE" | "MLE",
      problemId = "1A", handle = "alpha") => ({ id, handle, submittedAt: new Date(at * 1000), problemId, verdict });
    const comparison = analyzeStandings(standings, ["Alpha", "Beta"], { submissions: [
      submission("a", 99, "TLE"), submission("b", 100, "WA"), submission("b", 100, "WA", "1A", "Beta"),
      submission("c", 300, "AC"), submission("d", 150, "RTE"), submission("e", 300, "WA", "1A", "other"),
      submission("f", 180, "TLE", "1C"), submission("g", 399, "MLE", "1C"), submission("h", 400, "WA", "1C"),
      submission("i", 999, "WA"), submission("j", 223, "WA", "2A")
    ] });
    if (comparison.state !== "ready") throw Error(comparison.state);
    const problems = comparison.runs[0]!.problems;
    expect(problems[1]?.attempts).toEqual([
      { elapsed: 0, verdict: "WA" }, { elapsed: 50, verdict: "RTE" }, { elapsed: 200, verdict: "AC" }
    ]);
    expect(problems[2]?.judgeId).toBe("1C");
    expect(problems[2]?.attempts).toEqual([{ elapsed: 80, verdict: "TLE" }, { elapsed: 299, verdict: "MLE" }]);
    expect(problems[0]).toMatchObject({ elapsed: 80, attempts: [] });
  });

  it("uses the official start for contestants and never guesses a missing clock", () => {
    const row = { ...entry(["solo"], 40, "CONTESTANT", 0), problemResults: [ac(), miss, miss] };
    const submissions = [{ id: "1", handle: "solo", submittedAt: new Date(140000), problemId: "1A", verdict: "AC" as const }];
    for (const startTimeSeconds of [100, undefined]) {
      const comparison = analyzeStandings({
        ...standings, contest: { ...standings.contest, startTimeSeconds }, rows: [row]
      }, ["solo"], { submissions });
      if (comparison.state !== "ready") throw Error(comparison.state);
      expect(comparison.runs[0]?.problems[0]).toMatchObject(startTimeSeconds
        ? { elapsed: 40, attempts: [{ elapsed: 40, verdict: "AC" }] }
        : { elapsed: null, attempts: [] });
    }
  });

  it("never turns practice, unsupported scoring or frozen results into timed runs", () => {
    expect(analyzeStandings({...standings, rows:[entry(["a"], 12, "PRACTICE")]},["a"]).state).toBe("practice");
    expect(analyzeStandings({...standings, contest:{...standings.contest,type:"CF"}},["Alpha"]).state).toBe("unsupported");
    expect(analyzeStandings({...standings, contest:{...standings.contest,frozen:true}},["Alpha"]).state).toBe("unfinished");
    expect(analyzeStandings(standings,["unrelated"]).state).toBe("unmatched");
  });
});

it("times regular rounds from synced ACs and includes only participating friend rosters", () => {
  const official = (handle: string) => ({
    ...entry([handle], 1, "CONTESTANT"), problemResults: [{ ...ac(1), points: 450 }, miss, miss]
  });
  const submission = (handle: string, seconds: number) => ({
    handle, id: String(seconds), submittedAt: new Date(seconds * 1000), verdict: "AC" as const, problemId: "1A"
  });
  const result = analyzeStandings({
    ...standings, contest: { ...standings.contest, type: "CF", startTimeSeconds: 100 },
    rows: ["me", "friend", "outsider", "practice"].map(official)
  }, ["me"], {
    submissions: [submission("me", 220)],
    friendSubmissions: [submission("friend", 210), submission("friend", 190), submission("practice", 400)]
  });
  if (result.state !== "ready") throw Error(result.state);
  expect(result.runs[0]).toMatchObject({ comparison: "friends", peers: 1 });
  expect(result.runs[0]?.problems[0]).toMatchObject({ median: 90, elapsed: 120, timed: 1 });
  expect(JSON.stringify(result)).not.toContain('"friend"');
});

it("pools official and completed virtual friends once, using each run's own clock", () => {
  const round = {
    ...standings, contest: { ...standings.contest, type: "CF", startTimeSeconds: 100 },
    rows: [entry(["official"], 60, "CONTESTANT")]
  };
  const attempt = (handle: string, at: number, virtualStartSeconds?: number, virtualTeamId?: number) => ({
    handle, id: String(at), submittedAt: new Date(at * 1000), verdict: "AC" as const, problemId: "1A",
    virtualStartSeconds, virtualTeamId
  });
  const result = analyzeStandings(round, ["me"], {
    now: 2000,
    submissions: [attempt("me", 620, 500), attempt("me", 505), { ...attempt("me", 550, 500), verdict: "WA" }],
    friendSubmissions: [
      attempt("official", 160), attempt("official", 510, 500),
      attempt("friend", 1020, 1000, 7), attempt("teammate", 1020, 1000, 7),
      attempt("friend", 1505, 1500), attempt("practice", 1200),
      attempt("unfinished", 1890, 1800), attempt("late", 1300, 1000),
      { ...attempt("zero", 805, 800), verdict: "WA" }
    ]
  });
  if (result.state !== "ready") throw Error(result.state);
  const [run] = result.runs;
  expect(run).toMatchObject({ comparison: "friends", virtual: true, peers: 3 });
  expect(run!.problems[0]).toMatchObject({
    known: 3, solves: 2, median: 40, elapsed: 120,
    attempts: [{ elapsed: 50, verdict: "WA" }, { elapsed: 120, verdict: "AC" }]
  });
  expect(run!.bySolved.map(g => [g.total, g.peers])).toEqual([[0, 1], [1, 2]]);
  const official = analyzeStandings(round, ["official"], {
    submissions: [attempt("official", 160)], friendSubmissions: [attempt("friend", 1020, 1000)]
  });
  expect(official).toMatchObject({ state: "ready", runs: [{ virtual: false, peers: 1 }] });
});
